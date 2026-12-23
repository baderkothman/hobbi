import { z } from 'zod';
import { assertSafeTarget, SEED_ACCOUNTS, SEED_CLUBS } from './seed.js';

const env = (overrides: Partial<{ NODE_ENV: string; DATABASE_URL: string }>) => ({
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5433/hobbi',
  AUTH_PASSWORD_LOG_N: 10,
  ...overrides,
});

describe('seed safety', () => {
  it('runs only against local hosts outside production', () => {
    expect(() => assertSafeTarget(env({}))).not.toThrow();
    expect(() => assertSafeTarget(env({ DATABASE_URL: 'postgresql://u:p@postgres:5432/hobbi' }))).not.toThrow();
    expect(() => assertSafeTarget(env({ NODE_ENV: 'production' }))).toThrow(/production/);
    expect(() => assertSafeTarget(env({ DATABASE_URL: 'postgresql://u:p@ep-x.neon.tech/hobbi' }))).toThrow(/non-local/);
  });

  it('uses valid v4 ids and example.com addresses only', () => {
    for (const club of SEED_CLUBS) {
      expect(z.uuidv4().safeParse(club.id).success, club.id).toBe(true);
      if (club.location) expect(z.uuidv4().safeParse(club.location.id).success, club.location.id).toBe(true);
    }
    for (const account of SEED_ACCOUNTS) {
      expect(z.uuidv4().safeParse(account.id).success, account.id).toBe(true);
      expect(account.email.endsWith('@example.com')).toBe(true);
    }
  });
});
