/**
 * Writes `apps/api/openapi.json`, the exported API contract that `@hobbi/types` is generated
 * from (DECISIONS D-001). It builds the application graph without listening and without opening
 * any database or storage connection:
 *
 *   pnpm --filter api build && pnpm --filter api openapi:export
 *
 * `pnpm openapi:check` at the repository root regenerates everything and fails on drift.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

// Placeholders that satisfy the env schema. Nothing connects: the pg pool is lazy and the storage
// disk is in-memory. Real values in the environment are ignored on purpose, so the output is the
// same on every machine.
const EXPORT_ENV: Record<string, string> = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'fatal',
  DATABASE_URL: 'postgresql://openapi:openapi@127.0.0.1:1/openapi',
  STORAGE_DRIVER: 'memory',
  SWAGGER_ENABLED: 'false',
  AUTH_JWT_SECRET: 'openapi-export-placeholder-not-a-real-secret-000',
  PASSWORD_RESET_URL: 'http://localhost:3000/reset-password',
  CLUB_INVITATION_URL: 'http://localhost:3000/club-invitations/accept',
  MAIL_TRANSPORT: 'memory',
  JOBS_ENABLED: 'false',
  CURSOR_SIGNING_SECRET: 'openapi-export-placeholder-cursor-secret-0000',
  OUTBOX_DRIVER: 'memory',
  PUSH_TRANSPORT: 'memory',
};

export const OPENAPI_FILE = fileURLToPath(new URL('../../openapi.json', import.meta.url));

async function main(): Promise<void> {
  Object.assign(process.env, EXPORT_ENV);
  // Imported only now: app.setup loads the config module, whose ConfigModule.forRoot validates the
  // environment (and reads .env) as soon as it is evaluated, before EXPORT_ENV would otherwise apply.
  const { apiVersion } = await import('../app.setup.js');
  const { buildOpenApiDocument } = await import('../common/swagger/openapi.js');
  const { AppModule } = await import('../app.module.js');
  // abortOnError: false, so a failed start throws into main().catch and is printed; with the logger off, Nest's default
  // (exit 1) would hide the reason.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false, bodyParser: false, abortOnError: false });
  try {
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    const document = buildOpenApiDocument(app, apiVersion());
    writeFileSync(OPENAPI_FILE, `${JSON.stringify(document, null, 2)}\n`);
    console.log(`Wrote ${Object.keys(document.paths).length} paths to openapi.json`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
