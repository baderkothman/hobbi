#!/usr/bin/env node
// J1 on native, end to end against the isolated e2e API (scripts/e2e-api.mjs, port 3012).
//
// Maestro can't run SQL or share state between accounts, so this script drives it:
//   1. seeds, through the API: a fresh club owner and explorer, a club with a location, a verified
//      club (document upload, admin approval), an active subscription (admin-only, Q-07) and a
//      published activity with a session starting in 30 minutes (Europe/Budapest);
//   2. explorer (Maestro): discover, search, open the activity, request a spot, see Pending;
//   3. club (Maestro): approve the request (C10);
//   4. explorer (Maestro): open the ticket; the code shown must match the API's;
//   5. club (Maestro): check the explorer in by ticket code (C11);
//   6. ends the session with one SQL update on the local hobbi_e2e database (test harness only;
//      refuses a non-local database), then the explorer (Maestro) posts a review.
// Club setup screens (C01, C03, C04, C06–C09) aren't on native yet, so step 1 uses the API.
//
// Usage (from apps/mobile):
//   E2E_PASSWORD=… node .maestro/j1/run.mjs --device <udid|emulator-5554> --app-id host.exp.Exponent|host.exp.exponent
//     [--app-url exp://127.0.0.1:8081] [--api http://localhost:3012]
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const apiDir = resolve(here, '../../../api');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const API = arg('api', 'http://localhost:3012');
const DEVICE = arg('device');
const APP_ID = arg('app-id');
const APP_URL = arg('app-url', 'exp://127.0.0.1:8081');
const PASSWORD = process.env.E2E_PASSWORD;
if (!DEVICE || !APP_ID || !PASSWORD) {
  console.error('Usage: E2E_PASSWORD=… node .maestro/j1/run.mjs --device <id> --app-id <bundle id>');
  process.exit(1);
}

const ORIGIN = { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-site' };
const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

/** A signed-in API session (cookie, as the web client), with JSON helpers that fail loudly. */
async function signIn(email) {
  const res = await fetch(`${API}/v1/auth/login`, { method: 'POST', headers: { ...ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, client: 'web' }) });
  if (res.status !== 200) throw new Error(`login ${email}: ${res.status}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const call = async (method, path, body, expect = [200, 201]) => {
    const r = await fetch(`${API}${path}`, { method, headers: { ...ORIGIN, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    if (!expect.includes(r.status)) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : undefined;
  };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b ?? {}), put: (p, b) => call('PUT', p, b) };
}

async function register(accountType, displayName) {
  const email = `native-e2e-j1-${accountType}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const res = await fetch(`${API}/v1/auth/register`, {
    method: 'POST',
    headers: { ...ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ accountType, email, password: PASSWORD, displayName, dateOfBirth: '1990-05-01', client: 'web' }),
  });
  if (res.status !== 201) throw new Error(`register ${accountType}: ${res.status} ${await res.text()}`);
  return email;
}

async function endSession(sessionId) {
  const line = readFileSync(resolve(apiDir, '.env'), 'utf8').split('\n').find((l) => l.startsWith('DATABASE_URL='));
  const url = new URL(line.slice('DATABASE_URL='.length).replace(/^"(.*)"$/, '$1'));
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('Refusing: DATABASE_URL is not a local database.');
  url.pathname = '/hobbi_e2e';
  const { Client } = createRequire(resolve(apiDir, 'package.json'))('pg');
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await client.query(`UPDATE activity_sessions SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' WHERE id = $1`, [sessionId]);
  } finally {
    await client.end();
  }
}

function maestro(flow, env) {
  const vars = Object.entries({ APP_ID, APP_URL, PASSWORD, ...env }).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
  console.log(`\n▶ ${flow}`);
  const r = spawnSync('maestro', ['--device', DEVICE, 'test', resolve(here, flow), ...vars], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`✖ ${flow} failed`);
    process.exit(1);
  }
}

// ---- 1. Seed -------------------------------------------------------------------------------
const stamp = Date.now().toString(36);
const title = `Native bouldering ${stamp}`;
const clubEmail = await register('club', 'J1 Native Founder');
const explorerEmail = await register('explorer', 'J1 Native Climber');
const owner = await signIn(clubEmail);
const admin = await signIn('web-e2e-admin@example.com');

const club = await owner.post('/v1/clubs', { name: `J1 Native Club ${stamp}` });
const location = await owner.post(`/v1/clubs/${club.id}/locations`, { name: 'Main wall', addressLine1: 'Fő utca 2', city: 'Budapest', countryCode: 'HU', location: { lat: 47.5, lng: 19.04 } });
const sports = (await owner.get('/v1/categories')).data.find((c) => c.slug === 'sports') ?? (await owner.get('/v1/categories')).data[0];
const activity = await owner.post(`/v1/clubs/${club.id}/activities`, { title, categoryId: sports.id, locationId: location.id, price: { amountMinor: 3000, currency: 'HUF' }, defaultCapacity: 6 });
const inMinutes = (n) => new Date(Date.now() + n * 60_000).toISOString().replace(/\.\d+Z$/, 'Z');
const session = await owner.post(`/v1/activities/${activity.id}/sessions`, { startsAt: inMinutes(30), endsAt: inMinutes(150), timezone: 'Europe/Budapest' });

const started = await owner.post('/v1/media/uploads', { purpose: 'verification_document', contentType: 'application/pdf', sizeBytes: PDF.length, clubId: club.id });
const put = await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: PDF });
if (!put.ok) throw new Error(`upload PUT: ${put.status}`);
const doc = await owner.post(`/v1/media/${started.media.id}/complete`);
const request = await owner.post(`/v1/clubs/${club.id}/verification-requests`, { documents: [{ mediaId: doc.id, type: 'business_registration' }] });
await admin.post(`/v1/admin/verification-requests/${request.current.id}/approve`);
await admin.put(`/v1/admin/clubs/${club.id}/subscription`, { status: 'active', currentPeriodEnd: inMinutes(60 * 24 * 30), note: 'Native J1 end-to-end test.' });
await owner.post(`/v1/activities/${activity.id}/publish`);
console.log(`seeded: club ${club.id}, activity "${title}", session ${session.id}`);

// ---- 2–6. The journey -----------------------------------------------------------------------
maestro('explorer-request.yaml', { EMAIL: explorerEmail, TITLE: title });
maestro('club-approve.yaml', { EMAIL: clubEmail, NAME: 'J1 Native Climber' });

const explorer = await signIn(explorerEmail);
const booking = (await explorer.get('/v1/me/bookings?when=upcoming')).data.find((b) => b.session.id === session.id);
if (booking?.status !== 'approved') throw new Error(`expected an approved booking, got ${booking?.status}`);
const { ticketCode } = await explorer.get(`/v1/bookings/${booking.id}/ticket`);

maestro('explorer-ticket.yaml', { EMAIL: explorerEmail, TICKET: ticketCode });
maestro('club-checkin.yaml', { EMAIL: clubEmail, TICKET: ticketCode, NAME: 'J1 Native Climber' });
const roster = await owner.get(`/v1/sessions/${session.id}/participants`);
if (roster.data[0]?.attendance?.status !== 'present') throw new Error(`expected attendance present, got ${JSON.stringify(roster.data[0]?.attendance)}`);

await endSession(session.id);
maestro('explorer-review.yaml', { EMAIL: explorerEmail, TITLE: title });
const reviews = await explorer.get('/v1/me/reviews');
if (!reviews.data.some((r) => r.activity?.id === activity.id && r.rating === 5)) throw new Error('the review was not stored');

console.log('\n✔ J1 passed on', DEVICE);
