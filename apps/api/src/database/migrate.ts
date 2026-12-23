/**
 * Applies committed migrations from `apps/api/drizzle/`. Run as a deliberate deploy step
 * (Railway pre-deploy), never at app startup (D-005):
 *
 *   pnpm --filter api db:migrate
 *
 * Uses MIGRATION_DATABASE_URL (Neon's direct, non-pooled endpoint), else DATABASE_URL.
 */
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { z } from 'zod';
import { buildPoolConfig } from './pool-config.js';

export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url));

export async function runMigrations(url: string, ssl: 'disable' | 'require' | 'verify-full'): Promise<void> {
  const pool = new Pool(buildPoolConfig({ url, ssl, max: 1, queryTimeoutMs: 600_000, applicationName: 'hobbi-migrate' }));
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await pool.end();
  }
}

const MigrateEnv = z.object({
  MIGRATION_DATABASE_URL: z.url().optional(),
  DATABASE_URL: z.url().optional(),
  DATABASE_SSL: z.enum(['disable', 'require', 'verify-full']).default('disable'),
});

async function main(): Promise<void> {
  const env = MigrateEnv.parse(process.env);
  const url = env.MIGRATION_DATABASE_URL ?? env.DATABASE_URL;
  if (!url) throw new Error('Set MIGRATION_DATABASE_URL or DATABASE_URL');
  const started = Date.now();
  await runMigrations(url, env.DATABASE_SSL);
  // Host and credentials are deliberately not printed.
  console.log(JSON.stringify({ msg: 'migrations applied', durationMs: Date.now() - started }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(JSON.stringify({ msg: 'migration failed', error: error instanceof Error ? error.message : String(error) }));
    process.exit(1);
  });
}
