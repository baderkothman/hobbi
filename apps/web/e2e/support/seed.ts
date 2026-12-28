import { expect, request, type APIRequestContext, type Browser, type BrowserContext, type BrowserContextOptions } from '@playwright/test';
import { API, statePath } from '../global-setup';

/**
 * API seeding for journeys whose club setup is already covered through the UI by J1. Everything goes
 * through the public API as the real roles would (no SQL); fresh accounts per call, so reruns never
 * collide.
 */
const headers = { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-site' };
const password = () => process.env.E2E_PASSWORD ?? '';
const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

export type Device = Pick<BrowserContextOptions, 'viewport' | 'isMobile' | 'hasTouch' | 'userAgent' | 'deviceScaleFactor'>;

export interface Account {
  email: string;
  name: string;
  api: APIRequestContext;
}

async function ok<T>(res: Awaited<ReturnType<APIRequestContext['get']>>, label: string): Promise<T> {
  expect(res.ok(), `${label}: ${res.status()} ${await res.text()}`).toBe(true);
  return (res.status() === 204 ? undefined : await res.json()) as T;
}

export async function newAccount(accountType: 'club' | 'explorer', name: string): Promise<Account> {
  const email = `web-e2e-${accountType}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  // Explicitly empty: inside a test, `request.newContext` inherits the test's `use` options, so a spec
  // that runs as a signed-in role would register with that role's cookie, and the API's session-fixation
  // defence would then end the role's session.
  const api = await request.newContext({ baseURL: API, extraHTTPHeaders: headers, storageState: { cookies: [], origins: [] } });
  await ok(await api.post('/v1/auth/register', { data: { accountType, email, password: password(), displayName: name, dateOfBirth: '1990-05-01', client: 'web' } }), 'register');
  await ok(await api.post('/v1/auth/login', { data: { email, password: password(), client: 'web' } }), 'login');
  return { email, name, api };
}

export async function adminApi(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: API, extraHTTPHeaders: headers, storageState: statePath('admin') });
}

/** A browser context signed in as the account, keeping the project's device. */
export async function browserFor(browser: Browser, device: Device, account: Account): Promise<BrowserContext> {
  return browser.newContext({ ...device, storageState: await account.api.storageState(), locale: 'en-US' });
}

export const post = <T>(api: APIRequestContext, path: string, data: object = {}) => api.post(path, { data }).then((r) => ok<T>(r, `POST ${path}`));
export const get = <T>(api: APIRequestContext, path: string) => api.get(path).then((r) => ok<T>(r, `GET ${path}`));

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString().replace(/\.\d+Z$/, 'Z');

export interface SeededClub {
  owner: Account;
  clubId: string;
  activityId: string;
  title: string;
}

/** Where a seeded venue is. Most specs use the default; area search needs a venue in a listed area. */
export interface Venue {
  addressLine1: string;
  city: string;
  countryCode: string;
  location: { lat: number; lng: number };
}
const BUDAPEST: Venue = { addressLine1: 'Fő utca 2', city: 'Budapest', countryCode: 'HU', location: { lat: 47.5, lng: 19.04 } };
export const BEIRUT: Venue = { addressLine1: 'Rue Hamra 12', city: 'Beirut', countryCode: 'LB', location: { lat: 33.8963, lng: 35.4823 } };

/** A verified club (document upload, admin approval) with an active subscription and a published activity. */
export async function seedPublishedActivity(title: string, venue: Venue = BUDAPEST): Promise<SeededClub> {
  const owner = await newAccount('club', 'Seeded Owner');
  const club = await post<{ id: string }>(owner.api, '/v1/clubs', { name: `Club ${title}` });
  const location = await post<{ id: string }>(owner.api, `/v1/clubs/${club.id}/locations`, { name: 'Main wall', ...venue });
  const categories = await get<{ data: { id: string; slug: string }[] }>(owner.api, '/v1/categories');
  const category = categories.data.find((c) => c.slug === 'sports') ?? categories.data[0]!;
  const activity = await post<{ id: string }>(owner.api, `/v1/clubs/${club.id}/activities`, {
    title,
    categoryId: category.id,
    locationId: location.id,
    price: { amountMinor: 0, currency: 'EUR' },
    defaultCapacity: 1,
  });
  const started = await post<{ media: { id: string }; upload: { url: string; headers: Record<string, string> } }>(owner.api, '/v1/media/uploads', {
    purpose: 'verification_document',
    contentType: 'application/pdf',
    sizeBytes: PDF.length,
    clubId: club.id,
  });
  const put = await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: PDF });
  expect(put.ok, `upload PUT ${put.status}`).toBe(true);
  await post(owner.api, `/v1/media/${started.media.id}/complete`);
  const verification = await post<{ current: { id: string } }>(owner.api, `/v1/clubs/${club.id}/verification-requests`, { documents: [{ mediaId: started.media.id, type: 'business_registration' }] });
  const admin = await adminApi();
  await post(admin, `/v1/admin/verification-requests/${verification.current.id}/approve`);
  await admin.put(`/v1/admin/clubs/${club.id}/subscription`, { data: { status: 'active', currentPeriodEnd: at(60 * 24 * 30), note: 'Web e2e seed.' } }).then((r) => ok(r, 'subscription'));
  await admin.dispose();
  // Publishing needs at least one session.
  await addSession(owner, activity.id);
  await post(owner.api, `/v1/activities/${activity.id}/publish`);
  return { owner, clubId: club.id, activityId: activity.id, title };
}

/**
 * A capacity-1 session starting in 26 hours: offers are only made while the start is more than the
 * offer cutoff (2 h) away, and an offer lasts up to 12 h.
 */
export async function addSession(owner: Account, activityId: string, startsInMinutes = 26 * 60): Promise<string> {
  const s = await post<{ id: string }>(owner.api, `/v1/activities/${activityId}/sessions`, {
    startsAt: at(startsInMinutes),
    endsAt: at(startsInMinutes + 90),
    timezone: 'Europe/Budapest',
    capacity: 1,
  });
  return s.id;
}

/** Fills a capacity-1 session with a pending booking (a pending request already holds its seat). */
export async function fillSession(sessionId: string): Promise<{ holder: Account; bookingId: string }> {
  const holder = await newAccount('explorer', 'Seat Holder');
  const booking = await post<{ id: string }>(holder.api, `/v1/sessions/${sessionId}/bookings`, {});
  return { holder, bookingId: booking.id };
}

export async function joinWaitlist(account: Account, sessionId: string): Promise<string> {
  return (await post<{ id: string }>(account.api, `/v1/sessions/${sessionId}/waitlist-entries`)).id;
}

export async function cancelBooking(account: Account, bookingId: string): Promise<void> {
  await post(account.api, `/v1/bookings/${bookingId}/cancel`);
}
