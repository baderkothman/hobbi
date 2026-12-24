import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Client, Pool } from 'pg';
import { MIGRATIONS_FOLDER, runMigrations } from '../../src/database/migrate.js';

const SAFE_IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

/** Creates the test database on the same server if it is missing. Never drops anything. */
export async function ensureDatabase(url: string): Promise<void> {
  const target = new URL(url);
  const name = decodeURIComponent(target.pathname.slice(1));
  if (!SAFE_IDENTIFIER.test(name) || !name.endsWith('_test')) {
    throw new Error(`Refusing to prepare "${name}": test databases must be named *_test`);
  }
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!rowCount) await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }
}

export async function prepareTestDatabase(url: string): Promise<void> {
  await ensureDatabase(url);
  if (existsSync(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'))) {
    await runMigrations(url, 'disable');
  }
  // Queued messages from an earlier run would otherwise be relayed during this one.
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await clearOutbox(pool);
  } finally {
    await pool.end();
  }
}

/** Empties the outbox (D-017): messages, dead letters and the inbox. */
export async function clearOutbox(pool: Pool): Promise<void> {
  await pool.query('TRUNCATE outbox.messages, outbox.dead_letters, outbox.inbox');
}

/** Reference data shipped by migrations (e.g. the category catalogue); never truncated. */
const REFERENCE_TABLES = ['categories'];

/** Empties every application table between tests (keeps migration history and reference data). */
export async function truncateAll(pool: Pool): Promise<void> {
  const { rows } = await pool.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT (tablename = ANY($1))",
    [REFERENCE_TABLES],
  );
  if (rows.length === 0) return;
  const tables = rows.map((row) => `"public"."${row.tablename}"`).join(', ');
  await pool.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
  await clearOutbox(pool);
}
