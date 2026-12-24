import { outboxInboxStoreContract, outboxStoreContract } from '@nestjs/outbox/testing';
import { fromDrizzle, PostgresOutboxStore } from '@nestjs/outbox/postgres';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '../../database/schema/index.js';
import { TEST_DATABASE_URL } from '../../../test/support/test-env.js';
import { OUTBOX_SCHEMA } from './outbox.module.js';

/**
 * `@nestjs/outbox`'s store and inbox contracts against the schema our migration `0008_outbox`
 * created (D-017), through the same Drizzle executor the app uses, concurrency cases included.
 * It also proves the migration matches the package: the store refuses a schema that is behind.
 */
const pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 20 });
const db = drizzle({ client: pool, schema, casing: 'snake_case' });
const store = new PostgresOutboxStore({ executor: fromDrizzle(db), schema: OUTBOX_SCHEMA, migrate: false });
const harness = {
  store,
  transaction: <T>(work: (tx: unknown) => Promise<T>) => db.transaction((tx) => work(tx)),
};

describe('PostgresOutboxStore on our schema (contract)', () => {
  beforeAll(async () => {
    await store.onModuleInit(); // fails with OutboxSchemaError if the migration is behind the package
  });
  beforeEach(async () => {
    await pool.query(`TRUNCATE ${OUTBOX_SCHEMA}.messages, ${OUTBOX_SCHEMA}.dead_letters, ${OUTBOX_SCHEMA}.inbox`);
  });
  afterAll(async () => {
    await pool.query(`TRUNCATE ${OUTBOX_SCHEMA}.messages, ${OUTBOX_SCHEMA}.dead_letters, ${OUTBOX_SCHEMA}.inbox`);
    await pool.end();
  });

  for (const testCase of outboxStoreContract(() => harness, { concurrent: true })) {
    it(`store: ${testCase.name}`, () => testCase.run(), 30_000);
  }
  for (const testCase of outboxInboxStoreContract(() => harness, { concurrent: true })) {
    it(`inbox: ${testCase.name}`, () => testCase.run(), 30_000);
  }
});
