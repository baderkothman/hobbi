import { defineConfig } from 'drizzle-kit';

/**
 * Drizzle Kit generates SQL migrations from `src/database/schema`. Review every generated file
 * before committing it. Never run `drizzle-kit push` against a shared or hosted database (D-005).
 *
 *   pnpm --filter api db:generate --name <change>
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema/index.ts',
  out: './drizzle',
  casing: 'snake_case',
  strict: true,
  verbose: true,
  dbCredentials: {
    url: process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL ?? '',
  },
});
