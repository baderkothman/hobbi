import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../config/app-config.js';
import { ProblemException } from '../http/problem.exception.js';

type Position = Record<string, string | number>;

const invalidCursor = () =>
  new ProblemException({
    status: 400,
    code: 'INVALID_CURSOR',
    title: 'Invalid cursor',
    detail: 'Start again from the first page.',
    errors: [{ path: 'query.cursor', message: 'Not a cursor issued for this query' }],
  });

/**
 * Opaque, tamper-proof cursors (API_STANDARDS §6): base64url JSON of the last row's sort key,
 * HMAC-signed, and bound to the query's filters through `scope`, so a cursor cannot be edited
 * or replayed against a different filter.
 *
 * Keyset positions must be exact: encode timestamps from the database as text (`col::text`),
 * not via JS `Date`, which drops PostgreSQL's microseconds and repeats rows across pages.
 */
@Injectable()
export class Cursors {
  private readonly key: string;

  constructor(config: AppConfig) {
    this.key = config.env.CURSOR_SIGNING_SECRET;
  }

  encode(position: Position, scope: unknown): string {
    const body = Buffer.from(JSON.stringify({ p: position, s: this.scopeHash(scope) })).toString('base64url');
    return `${body}.${this.sign(body)}`;
  }

  decode<T extends Position>(cursor: string, scope: unknown): T {
    const [body, signature, extra] = cursor.split('.');
    if (!body || !signature || extra !== undefined) throw invalidCursor();
    const expected = Buffer.from(this.sign(body));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw invalidCursor();
    try {
      const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { p: T; s: string };
      if (parsed.s !== this.scopeHash(scope) || typeof parsed.p !== 'object' || parsed.p === null) throw invalidCursor();
      return parsed.p;
    } catch {
      throw invalidCursor();
    }
  }

  private sign(body: string): string {
    return createHmac('sha256', this.key).update(body).digest('base64url');
  }

  private scopeHash(scope: unknown): string {
    return createHash('sha256').update(JSON.stringify(scope ?? null)).digest('base64url').slice(0, 16);
  }
}
