import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

/**
 * TEST HARNESS ONLY, never imported by the app. The API has no way to move time, so, like the API's
 * own journey tests, the suite ends a session with one SQL update on the isolated `hobbi_e2e`
 * database that scripts/e2e-api.mjs serves. Refuses anything but a local database.
 */
// Playwright runs from apps/web (as global-setup's e2e/.auth paths assume).
const api = resolve(process.cwd(), '../api');

function e2eDatabaseUrl(): string {
  const line = readFileSync(resolve(api, '.env'), 'utf8')
    .split('\n')
    .find((l) => l.startsWith('DATABASE_URL='));
  if (!line) throw new Error('apps/api/.env has no DATABASE_URL');
  const url = new URL(line.slice('DATABASE_URL='.length).replace(/^"(.*)"$/, '$1'));
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('Refusing: DATABASE_URL is not a local database.');
  url.pathname = '/hobbi_e2e';
  return url.toString();
}

export async function endSession(sessionId: string): Promise<void> {
  type PgClient = { connect(): Promise<void>; query(sql: string, values: unknown[]): Promise<unknown>; end(): Promise<void> };
  const { Client } = createRequire(resolve(api, 'package.json'))('pg') as { Client: new (opts: { connectionString: string }) => PgClient };
  const client = new Client({ connectionString: e2eDatabaseUrl() });
  await client.connect();
  try {
    await client.query(`UPDATE activity_sessions SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' WHERE id = $1`, [sessionId]);
  } finally {
    await client.end();
  }
}

/** Ends a spot offer now (the API has no way to move time); the entry stays `offered` until the API or the sweeper sees it. */
export async function expireOffer(entryId: string): Promise<void> {
  type PgClient = { connect(): Promise<void>; query(sql: string, values: unknown[]): Promise<unknown>; end(): Promise<void> };
  const { Client } = createRequire(resolve(api, 'package.json'))('pg') as { Client: new (opts: { connectionString: string }) => PgClient };
  const client = new Client({ connectionString: e2eDatabaseUrl() });
  await client.connect();
  try {
    await client.query(`UPDATE waitlist_entries SET offer_expires_at = now() - interval '1 minute' WHERE id = $1 AND status = 'offered'`, [entryId]);
  } finally {
    await client.end();
  }
}
