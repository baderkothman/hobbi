// Shared harness for the native journey scripts (j1/run.mjs, j2/run.mjs). Test-only: it talks to the
// isolated e2e API through its public endpoints, and its two SQL helpers touch only the local
// `hobbi_e2e` database (they refuse anything else).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../api');
const ORIGIN = { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-site' };
const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

/** Reads `--name value` arguments and the password; exits with usage when something is missing. */
export function options(script) {
  const arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : fallback;
  };
  const o = { API: arg('api', 'http://localhost:3012'), DEVICE: arg('device'), APP_ID: arg('app-id'), APP_URL: arg('app-url', 'exp://127.0.0.1:8081'), PASSWORD: process.env.E2E_PASSWORD };
  if (!o.DEVICE || !o.APP_ID || !o.PASSWORD) {
    console.error(`Usage: E2E_PASSWORD=… node ${script} --device <id> --app-id <bundle id>`);
    process.exit(1);
  }
  return o;
}

export function harness({ API, DEVICE, APP_ID, APP_URL, PASSWORD }, flowsDir) {
  const inMinutes = (n) => new Date(Date.now() + n * 60_000).toISOString().replace(/\.\d+Z$/, 'Z');

  /** A signed-in API session (cookie, as the web client), with JSON helpers that fail loudly. */
  async function signIn(email) {
    const res = await fetch(`${API}/v1/auth/login`, { method: 'POST', headers: { ...ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, client: 'web' }) });
    if (res.status !== 200) throw new Error(`login ${email}: ${res.status}`);
    const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const call = async (method, path, body, expect = [200, 201, 204]) => {
      const r = await fetch(`${API}${path}`, { method, headers: { ...ORIGIN, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const text = await r.text();
      if (!expect.includes(r.status)) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 300)}`);
      return text ? JSON.parse(text) : undefined;
    };
    return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b ?? {}), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b) };
  }

  async function register(accountType, displayName) {
    const email = `native-e2e-${accountType}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
    const res = await fetch(`${API}/v1/auth/register`, {
      method: 'POST',
      headers: { ...ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ accountType, email, password: PASSWORD, displayName, dateOfBirth: '1990-05-01', client: 'web' }),
    });
    if (res.status !== 201) throw new Error(`register ${accountType}: ${res.status} ${await res.text()}`);
    return email;
  }

  /**
   * A verified club (document upload, admin approval) with an active subscription (admin-only, Q-07)
   * and a published activity whose first session starts in `startsInMinutes`.
   */
  async function seedClub({ title, ownerName = 'Native Founder', price = { amountMinor: 3000, currency: 'HUF' }, capacity = 6, startsInMinutes = 30 }) {
    const ownerEmail = await register('club', ownerName);
    const owner = await signIn(ownerEmail);
    const admin = await signIn('web-e2e-admin@example.com');
    const club = await owner.post('/v1/clubs', { name: `Club ${title}` });
    const location = await owner.post(`/v1/clubs/${club.id}/locations`, { name: 'Main wall', addressLine1: 'Fő utca 2', city: 'Budapest', countryCode: 'HU', location: { lat: 47.5, lng: 19.04 } });
    const categories = (await owner.get('/v1/categories')).data;
    const category = categories.find((c) => c.slug === 'sports') ?? categories[0];
    const activity = await owner.post(`/v1/clubs/${club.id}/activities`, { title, categoryId: category.id, locationId: location.id, price, defaultCapacity: capacity });
    const session = await owner.post(`/v1/activities/${activity.id}/sessions`, { startsAt: inMinutes(startsInMinutes), endsAt: inMinutes(startsInMinutes + 120), timezone: 'Europe/Budapest', capacity });
    const started = await owner.post('/v1/media/uploads', { purpose: 'verification_document', contentType: 'application/pdf', sizeBytes: PDF.length, clubId: club.id });
    const put = await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: PDF });
    if (!put.ok) throw new Error(`upload PUT: ${put.status}`);
    const doc = await owner.post(`/v1/media/${started.media.id}/complete`);
    const request = await owner.post(`/v1/clubs/${club.id}/verification-requests`, { documents: [{ mediaId: doc.id, type: 'business_registration' }] });
    await admin.post(`/v1/admin/verification-requests/${request.current.id}/approve`);
    await admin.put(`/v1/admin/clubs/${club.id}/subscription`, { status: 'active', currentPeriodEnd: inMinutes(60 * 24 * 30), note: 'Native end-to-end test.' });
    await owner.post(`/v1/activities/${activity.id}/publish`);
    return { owner, ownerEmail, club, activity, session };
  }

  function sql(statement, values) {
    const line = readFileSync(resolve(apiDir, '.env'), 'utf8').split('\n').find((l) => l.startsWith('DATABASE_URL='));
    const url = new URL(line.slice('DATABASE_URL='.length).replace(/^"(.*)"$/, '$1'));
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('Refusing: DATABASE_URL is not a local database.');
    url.pathname = '/hobbi_e2e';
    const { Client } = createRequire(resolve(apiDir, 'package.json'))('pg');
    const client = new Client({ connectionString: url.toString() });
    return client.connect().then(() => client.query(statement, values).finally(() => client.end()));
  }
  const endSession = (sessionId) => sql(`UPDATE activity_sessions SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' WHERE id = $1`, [sessionId]);
  const expireOffer = (entryId) => sql(`UPDATE waitlist_entries SET offer_expires_at = now() - interval '1 minute' WHERE id = $1 AND status = 'offered'`, [entryId]);

  function maestro(flow, env) {
    const vars = Object.entries({ APP_ID, APP_URL, PASSWORD, ...env }).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
    console.log(`\n▶ ${flow}`);
    const r = spawnSync('maestro', ['--device', DEVICE, 'test', resolve(flowsDir, flow), ...vars], { stdio: 'inherit' });
    if (r.status !== 0) {
      console.error(`✖ ${flow} failed`);
      process.exit(1);
    }
  }

  return { signIn, register, seedClub, endSession, expireOffer, maestro, inMinutes };
}
