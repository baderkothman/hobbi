import { request, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';
import { API, statePath } from './global-setup';
import { expect, test } from './fixtures';
import { endSession } from './support/time-travel';

/**
 * J1 through the real UI and the real API (no mocks): a new club sets up and asks for verification,
 * an admin approves it, the club publishes; an explorer discovers, requests and gets approved, shows
 * the ticket, is checked in, and reviews once the session has ended.
 *
 * Only two steps bypass the UI, both because no screen exists for them by design: the admin sets the
 * subscription through the API (Q-07, no billing provider), and one SQL update ends the session
 * (support/time-travel.ts, the API's own journey tests do the same).
 * Fresh accounts per run, so reruns never collide (BOOKING_EXISTS, one club per owner).
 */
const password = process.env.E2E_PASSWORD ?? '';
const headers = { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-site' };
const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

/** The project's device (viewport, touch, user agent), passed on so the phone run is a real phone layout. */
type Device = Pick<BrowserContextOptions, 'viewport' | 'isMobile' | 'hasTouch' | 'userAgent' | 'deviceScaleFactor'>;

async function signedInContext(browser: Browser, device: Device, accountType: 'club' | 'explorer', name: string): Promise<BrowserContext> {
  const email = `web-e2e-j1-${accountType}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const api = await request.newContext({ baseURL: API, extraHTTPHeaders: headers });
  const reg = await api.post('/v1/auth/register', { data: { accountType, email, password, displayName: name, dateOfBirth: '1990-05-01', client: 'web' } });
  expect(reg.status(), await reg.text()).toBe(201);
  const login = await api.post('/v1/auth/login', { data: { email, password, client: 'web' } });
  expect(login.status()).toBe(200);
  const storageState = await api.storageState();
  await api.dispose();
  return browser.newContext({ ...device, storageState, locale: 'en-US' });
}

/** `YYYY-MM-DDTHH:mm` in UTC, for a datetime-local input with the schedule time zone set to UTC. */
const utcLocal = (minutesFromNow: number) => new Date(Date.now() + minutesFromNow * 60_000).toISOString().slice(0, 16);

async function pick(page: Page, trigger: string, option?: string) {
  await page.getByTestId(trigger).click();
  const options = page.getByRole('option');
  await (option ? options.filter({ hasText: option }) : options).first().click();
}

test.describe('J1: discover, request, approve, ticket, check-in, review', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(180_000);

  test('a verified club and an explorer complete the booking journey', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const stamp = Date.now().toString(36);
    const clubName = `J1 Climbing ${stamp}`;
    const title = `Evening bouldering ${stamp}`;

    // --- The club sets up (C01, C06, C08, C09) -----------------------------------------------
    const clubCtx = await signedInContext(browser, device, 'club', 'J1 Founder');
    const club = await clubCtx.newPage();
    await club.goto('/en/club/new');
    await club.locator('#club-name').fill(clubName);
    await club.getByTestId('club-register-submit').click();
    await club.waitForURL(/\/en\/club\/[0-9a-f-]{36}$/);
    const clubId = club.url().split('/').pop()!;

    await club.goto(`/en/club/${clubId}/locations`);
    await club.getByTestId('location-add').click();
    for (const [k, v] of Object.entries({ name: 'Main wall', addressLine1: 'Fő utca 2', city: 'Budapest', postalCode: '1011', countryCode: 'HU', lat: '47.5', lng: '19.04' }))
      await club.locator(`#loc-${k}`).fill(v);
    await club.getByTestId('location-save').click();
    await expect(club.getByText('Main wall')).toBeVisible();

    await club.goto(`/en/club/${clubId}/activities/new`);
    await club.locator('#act-title').fill(title);
    await pick(club, 'activity-category');
    await pick(club, 'activity-location', 'Main wall');
    await club.locator('#act-price').fill('3000');
    await club.locator('#act-cur').fill('HUF');
    await club.locator('#act-cap').fill('6');
    await club.getByTestId('activity-save').click();
    await club.waitForURL(/\/activities\/[0-9a-f-]{36}\/schedule$/);
    const scheduleUrl = club.url();

    // Starts in 30 minutes, so the check-in window (from 1 hour before) is already open.
    await club.locator('#tz').fill('UTC');
    await club.locator('#one-start').fill(utcLocal(30));
    await club.locator('#one-end').fill(utcLocal(150));
    await club.getByTestId('session-add').click();
    await expect(club.getByTestId('club-session')).toHaveCount(1);

    // Only verified clubs may publish (BR-CLB): the API refuses and the page links to verification.
    await club.getByTestId('activity-publish').click();
    await expect(club.getByTestId('publish-error')).toBeVisible();

    // --- Verification (C04) through the browser upload, approved by an admin (AD07, AD08) ------
    await club.goto(`/en/club/${clubId}/verification`);
    await club.locator('input[type="file"]').setInputFiles({ name: 'registration.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(club.getByRole('list', { name: 'Documents' }).getByRole('listitem')).toHaveCount(1);
    await club.getByTestId('verification-submit').click();

    const adminCtx = await browser.newContext({ ...device, storageState: statePath('admin'), locale: 'en-US' });
    const admin = await adminCtx.newPage();
    await admin.goto('/en/admin/verification');
    await admin.getByTestId('verification-row').filter({ hasText: clubName }).getByRole('link').click();
    await admin.getByTestId('verification-approve').click();
    await admin.waitForURL(/\/en\/admin\/verification$/);

    // Q-07: only an admin sets the subscription until a billing provider exists; there is no screen.
    const adminApi = await request.newContext({ baseURL: API, extraHTTPHeaders: headers, storageState: statePath('admin') });
    const sub = await adminApi.put(`/v1/admin/clubs/${clubId}/subscription`, {
      data: { status: 'active', currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(), note: 'Web J1 end-to-end test.' },
    });
    expect(sub.status(), await sub.text()).toBe(200);
    await adminApi.dispose();

    await club.goto(scheduleUrl);
    await club.getByTestId('activity-publish').click();
    await expect(club.getByRole('button', { name: 'Unpublish' })).toBeVisible();

    // --- The explorer discovers and requests (E01, E03, E04) ----------------------------------
    const explorerCtx = await signedInContext(browser, device, 'explorer', 'J1 Climber');
    const explorer = await explorerCtx.newPage();
    await explorer.goto('/en/home');
    await explorer.waitForURL(/\/en\/discover$/);
    await explorer.locator('#discover-q').fill(title);
    await explorer.getByRole('search').getByRole('button').click();
    await explorer.waitForURL(/\/en\/discover\?q=/);
    await expect(explorer.getByRole('heading', { name: 'Picked for your interests' })).toHaveCount(0); // filtered: no recommendations
    await explorer.getByTestId('activity-card').filter({ hasText: title }).click();
    await explorer.waitForURL(/\/en\/activities\/[0-9a-f-]{36}$/);
    await explorer.getByTestId('request-booking').click();
    await explorer.locator('#booking-note').fill('First time, bringing my own shoes.');
    await explorer.getByTestId('send-booking').click();
    await expect(explorer.getByTestId('booking-sent')).toBeVisible();
    await expect(explorer.getByTestId('booking-sent')).toContainText('Pending');
    await explorer.getByTestId('booking-sent').getByRole('link').click();
    await explorer.waitForURL(/\/en\/bookings\/[0-9a-f-]{36}$/);
    const bookingUrl = explorer.url();
    await expect(explorer.getByTestId('show-ticket')).toHaveCount(0); // no ticket before approval

    // --- The club approves (C10) ---------------------------------------------------------------
    await club.goto(`/en/club/${clubId}/bookings`);
    const requestRow = club.getByTestId('booking-request').filter({ hasText: 'J1 Climber' });
    await requestRow.getByTestId('booking-approve').click();
    await expect(club.getByTestId('booking-request').filter({ hasText: 'J1 Climber' })).toHaveCount(0);

    // --- Ticket (E08, E09) -----------------------------------------------------------------------
    await explorer.goto(bookingUrl);
    await explorer.getByTestId('show-ticket').click();
    await expect(explorer.getByTestId('ticket-qr')).toBeVisible();
    const ticketCode = (await explorer.getByTestId('ticket-code').innerText()).trim();
    expect(ticketCode.length).toBeGreaterThan(3);

    // --- Check-in by ticket code (C11) -----------------------------------------------------------
    await club.goto(scheduleUrl);
    await club.getByTestId('club-session').getByRole('link').first().click();
    await club.waitForURL(/\/sessions\/[0-9a-f-]{36}$/);
    const sessionId = club.url().split('/').pop()!;
    await club.locator('#ticket-code').fill(ticketCode);
    await club.getByTestId('checkin-submit').click();
    await expect(club.getByTestId('participant').filter({ hasText: 'J1 Climber' }).getByRole('radio', { name: 'Present' })).toHaveAttribute('aria-checked', 'true');

    // --- Review after the session ends (E08, BR-REV-1) ---------------------------------------------
    await endSession(sessionId);
    await explorer.goto(bookingUrl);
    await explorer.getByTestId('star-5').click();
    await explorer.locator('#review-body').fill('Great routes and a friendly crew.');
    await explorer.getByTestId('post-review').click();
    await expect(explorer.getByText('5 of 5')).toBeVisible();
    await expect(explorer.getByTestId('review-form')).toHaveCount(0);

    await Promise.all([clubCtx.close(), adminCtx.close(), explorerCtx.close()]);
  });
});
