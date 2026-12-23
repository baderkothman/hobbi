import { randomUUID } from 'node:crypto';
import type {
  AuthenticationStorageSources,
  EmailTokenStore,
  RefreshTokenStore,
  SessionStore,
} from '@nestjs/authentication';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '../../database/schema/index.js';
import { truncateAll } from '../../../test/support/test-database.js';
import { TEST_DATABASE_URL } from '../../../test/support/test-env.js';
import { DrizzleAuthenticationStore } from './auth.store.js';
import { PrincipalLoader } from './principal.js';

/**
 * Runs `@nestjs/authentication`'s store contract suite against the real PostgreSQL schema.
 *
 * The suite invents user ids such as `user-<uuid>`, while our auth tables reference `users(id)`
 * with foreign keys. Rather than weaken the schema for the test, an adapter creates a real user
 * for each invented id the first time it is seen and maps ids in both directions.
 */
const TEST_MAX_PENDING = 5;
const pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 10 });
const db = drizzle({ client: pool, schema, casing: 'snake_case' });

let toReal = new Map<string, Promise<string>>();
let toFake = new Map<string, string>();

function realId(fake: string): Promise<string> {
  let pending = toReal.get(fake);
  if (!pending) {
    pending = db
      .insert(schema.users)
      .values({ email: `${randomUUID()}@contract.test`, accountType: 'explorer' })
      .returning({ id: schema.users.id })
      .then(([row]) => {
        toFake.set(row!.id, fake);
        return row!.id;
      });
    toReal.set(fake, pending);
  }
  return pending;
}

const fakeId = (real: string) => toFake.get(real) ?? real;

async function inbound<T extends { userId: string }>(record: T): Promise<T> {
  return { ...record, userId: await realId(record.userId) };
}

function outbound<T extends { userId: string }>(record: T | undefined): T | undefined {
  if (!record) return record;
  const copy = { ...record, userId: fakeId(record.userId) };
  delete (copy as { extra?: unknown }).extra;
  return copy;
}

function adapt(store: DrizzleAuthenticationStore): AuthenticationStorageSources {
  const sessions: SessionStore = {
    getSession: async (id) => outbound(await store.getSession(id)),
    createSession: async (record) => store.createSession(await inbound(record)),
    touchSession: (id, at) => store.touchSession(id, at),
    deleteSession: (id) => store.deleteSession(id),
    listUserSessions: async (userId) =>
      (await store.listUserSessions(await realId(userId))).map((record) => outbound(record)!),
    deleteUserSessions: async (userId) => store.deleteUserSessions(await realId(userId)),
  };
  const refreshTokens: RefreshTokenStore = {
    getRefreshToken: async (id) => outbound(await store.getRefreshToken(id)),
    saveRefreshToken: async (record) => store.saveRefreshToken(await inbound(record)),
    markRefreshTokenUsed: (id, at) => store.markRefreshTokenUsed(id, at),
    revokeRefreshTokenFamily: (familyId) => store.revokeRefreshTokenFamily(familyId),
    isRefreshTokenFamilyRevoked: (familyId) => store.isRefreshTokenFamilyRevoked(familyId),
    revokeUserRefreshTokens: async (userId) => store.revokeUserRefreshTokens(await realId(userId)),
  };
  const emailTokens: EmailTokenStore = {
    saveEmailToken: async (record) => store.saveEmailToken(await inbound(record)),
    consumeEmailToken: async (id, purpose) => outbound(await store.consumeEmailToken(id, purpose)),
    deleteUserEmailTokens: async (userId, purpose) => store.deleteUserEmailTokens(await realId(userId), purpose),
  };
  return { sessions, refreshTokens, emailTokens };
}

const cases = authenticationStoreContract(
  async () => {
    await truncateAll(pool);
    toReal = new Map();
    toFake = new Map();
    return adapt(new DrizzleAuthenticationStore(db, new PrincipalLoader(db), undefined, { maxPendingEmailTokens: TEST_MAX_PENDING }));
  },
  { contracts: ['sessions', 'refreshTokens', 'emailTokens'], concurrent: true, maxPending: TEST_MAX_PENDING },
);

describe('DrizzleAuthenticationStore: @nestjs/authentication contract', () => {
  afterAll(async () => {
    await truncateAll(pool);
    await pool.end();
  });

  it.each(cases.map((c) => [c.name, c] as const))('%s', async (_name, testCase) => {
    await testCase.run();
  });
});
