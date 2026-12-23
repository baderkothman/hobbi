import { AppConfig } from '../config/app-config.js';
import type { Env } from '../config/env.js';
import { ProblemException } from '../http/problem.exception.js';
import { Cursors } from './cursor.js';

const cursors = (secret = 'x'.repeat(40)) => new Cursors(new AppConfig({ CURSOR_SIGNING_SECRET: secret } as Env));

describe('Cursors', () => {
  const position = { createdAt: '2027-01-10T08:00:00.000Z', id: '9a7c1e52-4b3d-4f6a-8e2d-1c0b9a8f7e61' };

  it('round-trips a position for the same scope', () => {
    const c = cursors();
    expect(c.decode(c.encode(position, { status: 'open' }), { status: 'open' })).toEqual(position);
  });

  it('rejects tampering, another scope, another key and garbage', () => {
    const c = cursors();
    const token = c.encode(position, { status: 'open' });
    const [body, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ p: { ...position, id: 'other' }, s: 'x' })).toString('base64url');
    for (const bad of [`${forged}.${sig}`, `${body}.${sig}x`, 'garbage', `${body}.${sig}.extra`]) {
      expect(() => c.decode(bad, { status: 'open' })).toThrow(ProblemException);
    }
    expect(() => c.decode(token, { status: 'escalated' })).toThrow(ProblemException);
    expect(() => cursors('y'.repeat(40)).decode(token, { status: 'open' })).toThrow(ProblemException);
  });
});
