import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  IdempotencyStorage,
  type IdempotencyAcquireResult,
  type IdempotencyStore,
  type IdempotencyStoredPayload,
} from '@nestjs/idempotency';
import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { idempotencyKeys } from '../../database/schema/index.js';

const later = (ms: number) => sql`now() + ${ms} * interval '1 millisecond'`;
const live = sql`${idempotencyKeys.expiresAt} > now()`;
/** Rows are addressed by the key's SHA-256: exact (distinct strings never meet) and always indexable. */
const hashOf = (key: string) => createHash('sha256').update(key, 'utf8').digest('hex');

/**
 * PostgreSQL store for `@nestjs/idempotency` (D-010). Every method is one statement, and expiry
 * is judged by the database clock, so several instances agree. `acquire` is a single
 * `INSERT … ON CONFLICT DO UPDATE … WHERE expired`: of any number of concurrent callers for a free
 * or expired key exactly one gets the row back. The other methods are compare-and-set on `owner`.
 * Verified by the package's contract suite (`drizzle-idempotency.store.int-spec.ts`).
 */
@Injectable()
export class DrizzleIdempotencyStore implements IdempotencyStore {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    storage: IdempotencyStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(key: string, owner: string, fingerprint: string, lockTtl: number): Promise<IdempotencyAcquireResult> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const taken = await this.db
        .insert(idempotencyKeys)
        .values({ keyHash: hashOf(key), key, owner, fingerprint, response: null, expiresAt: later(lockTtl) })
        .onConflictDoUpdate({
          target: idempotencyKeys.keyHash,
          set: { owner, fingerprint, response: null, expiresAt: later(lockTtl), createdAt: sql`now()` },
          setWhere: sql`${idempotencyKeys.expiresAt} <= now()`,
        })
        .returning({ keyHash: idempotencyKeys.keyHash });
      if (taken.length) return { state: 'acquired' };
      const [found] = await this.db
        .select({ fingerprint: idempotencyKeys.fingerprint, response: idempotencyKeys.response })
        .from(idempotencyKeys)
        .where(and(eq(idempotencyKeys.keyHash, hashOf(key)), live));
      if (found) {
        return found.response === null
          ? { state: 'in-flight', fingerprint: found.fingerprint }
          : { state: 'completed', fingerprint: found.fingerprint, response: JSON.parse(found.response) as IdempotencyStoredPayload };
      }
      // It expired between the two statements: try to take it again.
    }
    throw new Error('Idempotency key kept expiring while being acquired');
  }

  async complete(key: string, owner: string, response: IdempotencyStoredPayload, ttl: number): Promise<boolean> {
    const rows = await this.db
      .update(idempotencyKeys)
      .set({ owner: null, response: JSON.stringify(response), expiresAt: later(ttl) })
      .where(and(eq(idempotencyKeys.keyHash, hashOf(key)), eq(idempotencyKeys.owner, owner), live))
      .returning({ keyHash: idempotencyKeys.keyHash });
    return rows.length > 0;
  }

  async release(key: string, owner: string): Promise<boolean> {
    const rows = await this.db
      .delete(idempotencyKeys)
      .where(and(eq(idempotencyKeys.keyHash, hashOf(key)), eq(idempotencyKeys.owner, owner), isNull(idempotencyKeys.response), live))
      .returning({ keyHash: idempotencyKeys.keyHash });
    return rows.length > 0;
  }

  async extend(key: string, owner: string, lockTtl: number): Promise<boolean> {
    const rows = await this.db
      .update(idempotencyKeys)
      .set({ expiresAt: later(lockTtl) })
      .where(and(eq(idempotencyKeys.keyHash, hashOf(key)), eq(idempotencyKeys.owner, owner), isNull(idempotencyKeys.response), live))
      .returning({ keyHash: idempotencyKeys.keyHash });
    return rows.length > 0;
  }

  /** Housekeeping: expired rows already count as absent; this only reclaims space. */
  async purgeExpired(): Promise<number> {
    const rows = await this.db.delete(idempotencyKeys).where(lt(idempotencyKeys.expiresAt, sql`now() - interval '1 hour'`)).returning({ keyHash: idempotencyKeys.keyHash });
    return rows.length;
  }
}
