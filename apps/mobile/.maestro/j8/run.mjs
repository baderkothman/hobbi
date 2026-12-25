#!/usr/bin/env node
// J8 (account lifecycle) on native, against the isolated e2e API (port 3012), with fresh accounts:
//   1. E28 deletion with the password → the restricted session (A09) → "Keep my account";
//   2. suspension: while the app is signed in with realtime connected, the admin suspends the account
//      (admin API; admin is web-only) and the app signs out with a neutral notice.
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/j8/run.mjs --device <id> --app-id <bundle id>
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const opts = options('.maestro/j8/run.mjs');
const { signIn, register, maestro } = harness(opts, here);
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- 1. Deletion and cancel ------------------------------------------------------------------------
const leaverEmail = await register('explorer', 'J8 Native Leaver');
const leaver = await signIn(leaverEmail);
maestro('explorer-delete.yaml', { EMAIL: leaverEmail });
const after = await leaver.get('/v1/me').catch((e) => ({ status: `error ${e.message}` }));
// The deletion request ended every other session (this script's included), so sign in again to check.
const again = await signIn(leaverEmail);
assert((await again.get('/v1/me')).status === 'active', `the deletion was cancelled (first read: ${after.status})`);

// --- 2. Suspension while signed in ------------------------------------------------------------------
const suspendedEmail = await register('explorer', 'J8 Native Suspended');
const suspended = await signIn(suspendedEmail);
const userId = (await suspended.get('/v1/me')).id;
const admin = await signIn('web-e2e-admin@example.com');
const vars = Object.entries({ APP_ID: opts.APP_ID, APP_URL: opts.APP_URL, PASSWORD: opts.PASSWORD, EMAIL: suspendedEmail }).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
console.log('\n▶ explorer-suspended.yaml');
const flow = spawn('maestro', ['--device', opts.DEVICE, 'test', resolve(here, 'explorer-suspended.yaml'), ...vars], { stdio: 'inherit' });
const done = new Promise((r) => flow.on('exit', r));
// Wait for the app's own sign-in (one more session than registration and this script made), then
// give it time to reach Settings and connect.
const sessionCount = async () => (await suspended.get('/v1/auth/sessions')).data.length;
const before = await sessionCount();
for (let i = 0; i < 120 && (await sessionCount()) <= before; i++) await sleep(1000);
await sleep(25_000);
await admin.post(`/v1/admin/users/${userId}/suspend`, { reason: 'Repeated harassment (J8 native test).' });
console.log('suspended through the admin API');
const code = await done;
if (code !== 0) {
  console.error('✖ explorer-suspended.yaml failed');
  process.exit(1);
}
console.log('\n✔ J8 native passed');
