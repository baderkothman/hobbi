import type { IdempotencyStorage } from '@nestjs/idempotency';
import { idempotencyStoreContract } from '@nestjs/idempotency/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '../../database/schema/index.js';
import { TEST_DATABASE_URL } from '../../../test/support/test-env.js';
import { DrizzleIdempotencyStore } from './drizzle-idempotency.store.js';

/**
 * `@nestjs/idempotency`'s store contract against real PostgreSQL, concurrency cases included
 * (16 racing callers per case over a pooled connection). Expiry runs on the database clock,
 * so the expiry cases wait in real time.
 */
const pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 20 });
const db = drizzle({ client: pool, schema, casing: 'snake_case' });
const storage = { registerSource: () => undefined } as unknown as IdempotencyStorage;
const store = new DrizzleIdempotencyStore(db, storage);

describe('DrizzleIdempotencyStore (contract)', () => {
  beforeAll(async () => {
    await pool.query('TRUNCATE idempotency_keys');
  });
  afterAll(async () => {
    await pool.query('TRUNCATE idempotency_keys');
    await pool.end();
  });

  for (const testCase of idempotencyStoreContract(() => store, { lockTtl: 800, concurrent: true })) {
    it(testCase.name, () => testCase.run(), 20_000);
  }

  it('purges only long-expired rows', async () => {
    await pool.query(`INSERT INTO idempotency_keys (key_hash, key, fingerprint, expires_at) VALUES ('h-old', 'old', 'f', now() - interval '2 hours'), ('h-fresh', 'fresh', 'f', now() + interval '1 hour')`);
    expect(await store.purgeExpired()).toBeGreaterThanOrEqual(1);
    const { rows } = await pool.query<{ key: string }>(`SELECT key FROM idempotency_keys WHERE key IN ('old', 'fresh')`);
    expect(rows.map((r) => r.key)).toEqual(['fresh']);
  });
});
