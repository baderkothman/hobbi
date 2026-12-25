#!/usr/bin/env node
// Starts an API instance for the frontend end-to-end suites, isolated from development data:
// - its own database (`hobbi_e2e`, created and migrated if missing) on the local Docker PostgreSQL;
// - the test storage bucket;
// - port 3012, jobs enabled (notifications, reminders) and raised rate limits, because the
//   suites sign in and register far more often than people do;
// - the e2e admin account, created if missing (password from E2E_PASSWORD);
// - a local mail outbox: mail is logged at debug level, and every password-reset or club-invitation
//   link in it is appended to `.e2e/outbox.jsonl` (gitignored), so the suites can follow the links
//   (A05, A07) as a person would from their inbox. Tokens are for the isolated e2e database only.
// It reuses apps/api/.env for everything else and never prints a secret.
//
// Usage: E2E_PASSWORD=… node scripts/e2e-api.mjs   (requires `pnpm --filter api build`)
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const api = resolve(root, 'apps/api');
const PORT = process.env.E2E_API_PORT ?? '3012';
const DB = 'hobbi_e2e';
const password = process.env.E2E_PASSWORD;
if (!password) {
  console.error('Set E2E_PASSWORD (the password of the web-e2e-* test accounts).');
  process.exit(1);
}

const env = Object.fromEntries(
  readFileSync(resolve(api, '.env'), 'utf8')
    .split('\n')
    .map((line) => line.match(/^([A-Z0-9_]+)=(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^"(.*)"$/, '$1')]),
);
const devUrl = new URL(env.DATABASE_URL);
if (!['127.0.0.1', 'localhost'].includes(devUrl.hostname)) {
  console.error('Refusing: apps/api/.env DATABASE_URL is not a local database.');
  process.exit(1);
}
const e2eUrl = new URL(devUrl);
e2eUrl.pathname = `/${DB}`;

const require = createRequire(resolve(api, 'package.json'));
const { Client } = require('pg');
const admin = new Client({ connectionString: devUrl.toString() });
await admin.connect();
const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB]);
if (exists.rowCount === 0) {
  await admin.query(`CREATE DATABASE ${DB}`);
  console.log(`created database ${DB}`);
}
await admin.end();

const overrides = {
  NODE_ENV: 'development',
  PORT,
  DATABASE_URL: e2eUrl.toString(),
  MIGRATION_DATABASE_URL: e2eUrl.toString(),
  STORAGE_BUCKET: process.env.E2E_STORAGE_BUCKET ?? 'hobbi-test',
  CORS_ORIGINS: 'http://localhost:3000',
  JOBS_ENABLED: 'true',
  RATE_LIMIT_PER_MINUTE: '5000',
  AUTH_RATE_LIMIT_PER_MINUTE: '1000',
  PASSWORD_RESET_RATE_LIMIT_PER_HOUR: '1000',
  MEDIA_UPLOAD_RATE_LIMIT_PER_HOUR: '1000',
  INVITATION_RATE_LIMIT_PER_HOUR: '1000',
  MESSAGE_RATE_LIMIT_PER_MINUTE: '1000',
  BROADCAST_RATE_LIMIT_PER_HOUR: '1000',
  ANNOUNCEMENT_RATE_LIMIT_PER_HOUR: '1000',
  REPORT_RATE_LIMIT_PER_HOUR: '1000',
  MAIL_TRANSPORT: 'log',
  LOG_LEVEL: 'debug',
};
const childEnv = { ...process.env, ...env, ...overrides };

const migrate = spawnSync('node', ['dist/database/migrate.js'], { cwd: api, env: childEnv, stdio: 'inherit' });
if (migrate.status !== 0) process.exit(migrate.status ?? 1);

const created = spawnSync('node', ['dist/cli/create-admin.js', '--email', 'web-e2e-admin@example.com', '--name', 'Web E2E Admin'], {
  cwd: api,
  env: childEnv,
  input: `${password}\n`,
  encoding: 'utf8',
});
console.log(created.status === 0 ? 'e2e admin ready' : 'e2e admin already exists (or could not be created; see the API log)');

const outboxDir = resolve(root, '.e2e');
mkdirSync(outboxDir, { recursive: true });
const outbox = resolve(outboxDir, 'outbox.jsonl');
const LINK = /https?:\/\/[^\s"'<>]+\/(reset-password|club-invitations\/accept)\?token=[A-Za-z0-9._~-]+/g;
const server = spawn('node', ['dist/main.js'], { cwd: api, env: childEnv, stdio: ['inherit', 'pipe', 'inherit'] });
// Match whole lines: a link can be split across two output chunks.
let pending = '';
server.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  const lines = (pending + chunk.toString()).split('\n');
  pending = lines.pop() ?? '';
  for (const line of lines) {
    for (const match of line.matchAll(LINK)) {
      const kind = match[1] === 'reset-password' ? 'password-reset' : 'club-invitation';
      appendFileSync(outbox, `${JSON.stringify({ kind, url: match[0], at: new Date().toISOString() })}\n`);
    }
  }
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
server.on('exit', (code) => process.exit(code ?? 0));
