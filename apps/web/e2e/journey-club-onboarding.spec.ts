import { request, type Page } from '@playwright/test';
import { API, statePath } from './global-setup';
import { expect, test } from './fixtures';
import type { Device } from './support/seed';

/**
 * J3 through the real UI and API: a new account registers as a club (A03), creates its club (C01),
 * sees Unverified next to the subscription state (C03), adds a location, a draft and a weekly
 * series (C06, C08, C09), is refused publishing until verified, uploads a document (C04), answers
 * an admin's request for information (AD08 → C04 → AD08), gets verified, and publishes. A visitor
 * then finds the activity. Only the subscription is set through the admin API: no screen exists for
 * it until a billing provider does (Q-07).
 */
const password = process.env.E2E_PASSWORD ?? '';
const headers = { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-site' };
const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
/** Visible form fields only: after a client navigation, Next keeps the previous route hidden in the DOM. */
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });
const day = (offsetDays: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test.describe('J3: club onboarding to the first published activity', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(180_000);

  test.describe('the journey', () => {
    // Publishing is refused twice on purpose (CLUB_NOT_VERIFIED, then SUBSCRIPTION_REQUIRED); the browser logs both 422s.
    test.use({ allowedConsole: [/status of 422 \(Unprocessable Entity\)/] });
  test('register, create the club, verify after an information request, publish', async ({ browserName, browser, page, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
      // WebKit drops the API's `__Host-sid` cookie (Secure) on plain-HTTP localhost, so a browser-made
      // session can't exist in local runs (FRONTEND_API_GAPS G-21). Production is HTTPS.
      test.skip(browserName === 'webkit', 'WebKit refuses Secure cookies over http://localhost (G-21)');
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const stamp = Date.now().toString(36);
    const clubName = `J3 Pottery ${stamp}`;
    const title = `Wheel throwing ${stamp}`;

    // --- A03: register as a club; /home sends a club with no club to C01 ------------------------
    await page.goto('/en/sign-in');
    await page.getByTestId('sign-in-register').click();
    await page.waitForURL(/\/en\/register$/);
    await page.getByText('I run a club').click();
    await field(page, 'Your name').fill('J3 Founder');
    await field(page, 'Email').fill(`web-e2e-j3-${stamp}@example.com`);
    await field(page, 'Password').fill(password);
    await field(page, 'Date of birth').fill('1988-04-12');
    await page.getByTestId('register-submit').click();
    await page.waitForURL(/\/en\/club\/new$/);

    // --- C01 → C03: separate verification and subscription states ------------------------------------
    await page.locator('#club-name').fill(clubName);
    await page.getByTestId('club-register-submit').click();
    await page.waitForURL(/\/en\/club\/[0-9a-f-]{36}$/);
    const clubId = page.url().split('/').pop()!;
    await expect(page.getByText('Unverified').first()).toBeVisible();
    await expect(page.getByTestId('club-setup')).toBeVisible();

    // --- C06, C08, C09 with a weekly series ----------------------------------------------------------
    await page.goto(`/en/club/${clubId}/locations`);
    await page.getByTestId('location-add').click();
    for (const [k, v] of Object.entries({ name: 'Studio', addressLine1: 'Király utca 10', city: 'Budapest', postalCode: '1061', countryCode: 'HU', lat: '47.5', lng: '19.06' }))
      await page.locator(`#loc-${k}`).fill(v);
    await page.getByTestId('location-save').click();
    await expect(page.getByText('Studio')).toBeVisible();

    await page.goto(`/en/club/${clubId}/activities/new`);
    await page.locator('#act-title').fill(title);
    await page.getByTestId('activity-category').click();
    await page.getByRole('option').first().click();
    await page.getByTestId('activity-location').click();
    await page.getByRole('option', { name: 'Studio' }).click();
    await page.locator('#act-price').fill('0');
    await page.locator('#act-cur').fill('EUR');
    await page.locator('#act-cap').fill('8');
    await page.getByTestId('activity-save').click();
    await page.waitForURL(/\/schedule$/);
    const scheduleUrl = page.url();
    await page.locator('#tz').fill('Europe/Budapest');
    await page.locator('#rep-from').fill(day(1));
    await page.locator('#rep-until').fill(day(29));
    await page.getByRole('button', { name: 'Add a weekly schedule' }).click();
    await expect(page.getByText('Schedule added.', { exact: false })).toBeVisible();
    await expect(page.getByTestId('club-session').first()).toBeVisible({ timeout: 15_000 });

    // Only verified clubs publish (BR-CLB): refused inline, with the way to verification.
    await page.getByTestId('activity-publish').click();
    await expect(page.getByTestId('publish-error')).toContainText('Verify your club');

    // --- C04: upload and submit ----------------------------------------------------------------------
    await page.getByTestId('publish-error').getByRole('link', { name: 'Verify your club' }).click();
    await page.waitForURL(/\/verification$/);
    // By its own label: earlier routes (the activity editor's cover picker) stay hidden in the DOM.
    await page.getByLabel('Add a document', { exact: true }).setInputFiles({ name: 'registration.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(page.getByRole('list', { name: 'Documents' }).getByRole('listitem')).toHaveCount(1);
    await page.getByTestId('verification-submit').click();
    await expect(page.getByText('Under review').first()).toBeVisible();

    // --- AD08: the admin asks for more information --------------------------------------------------
    const adminCtx = await browser.newContext({ ...device, storageState: statePath('admin'), locale: 'en-US' });
    const admin = await adminCtx.newPage();
    await admin.goto('/en/admin/verification');
    await admin.getByTestId('verification-row').filter({ hasText: clubName }).getByRole('link').click();
    await admin.getByRole('button', { name: 'Request information' }).click();
    await admin.getByRole('alertdialog').getByLabel('What do you need from the club?').fill('Please add the signed registration extract.');
    await admin.getByRole('alertdialog').getByRole('button', { name: 'Request information' }).click();
    await admin.waitForURL(/\/en\/admin\/verification$/);

    // --- C04: the club sees the note and answers -----------------------------------------------------
    await page.reload();
    await expect(page.getByText('Needs info').first()).toBeVisible();
    await expect(page.getByText('Please add the signed registration extract.')).toBeVisible();
    await page.locator('#ver-response').fill('Attached the signed extract.');
    await page.getByRole('button', { name: 'Send response' }).click();
    await expect(page.getByText('Under review').first()).toBeVisible();

    // --- AD08: approve; C03 shows Verified -----------------------------------------------------------
    await admin.goto('/en/admin/verification');
    await admin.getByTestId('verification-row').filter({ hasText: clubName }).getByRole('link').click();
    await admin.getByTestId('verification-approve').click();
    await admin.waitForURL(/\/en\/admin\/verification$/);
    await adminCtx.close();
    await page.goto(`/en/club/${clubId}`);
    await expect(page.getByText('Verified').first()).toBeVisible();

    // --- Subscription (admin-only until a billing provider exists, Q-07), then publish -------------------
    await page.goto(scheduleUrl);
    await page.getByTestId('activity-publish').click();
    await expect(page.getByTestId('publish-error')).toContainText('This needs an active club subscription.');
    await expect(page.getByTestId('publish-error').getByRole('link')).toHaveCount(0); // no upgrade or plan flow
    const adminApi = await request.newContext({ baseURL: API, extraHTTPHeaders: headers, storageState: statePath('admin') });
    const sub = await adminApi.put(`/v1/admin/clubs/${clubId}/subscription`, {
      data: { status: 'active', currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(), note: 'Web J3 end-to-end test.' },
    });
    expect(sub.status(), await sub.text()).toBe(200);
    await adminApi.dispose();
    await page.reload();
    await page.getByTestId('activity-publish').click();
    await expect(page.getByRole('button', { name: 'Unpublish' })).toBeVisible();

    // --- A visitor finds it --------------------------------------------------------------------------
    const visitorCtx = await browser.newContext({ ...device, locale: 'en-US' });
    const visitor = await visitorCtx.newPage();
    await visitor.goto(`/en/discover?q=${encodeURIComponent(title)}`);
    await expect(visitor.getByTestId('activity-card').filter({ hasText: title }).first()).toBeVisible();
    await visitorCtx.close();
  });

  });

  test.describe('registration refusals', () => {
    // The browser logs the API's 409 for the taken email; the test expects it.
    test.use({ allowedConsole: [/status of 409 \(Conflict\)/] });
    test('registration refuses people under 18 and emails already in use', async ({ page }) => {
    await page.goto('/en/register');
    await field(page, 'Your name').fill('Too Young');
    await field(page, 'Email').fill(`web-e2e-young-${Date.now()}@example.com`);
    await field(page, 'Password').fill(password);
    const seventeen = new Date();
    seventeen.setFullYear(seventeen.getFullYear() - 17);
    await field(page, 'Date of birth').fill(seventeen.toISOString().slice(0, 10));
    await page.getByTestId('register-submit').click();
    await expect(page.getByText('You must be 18 or older to use Hobbi.')).toBeVisible();

    await field(page, 'Date of birth').fill('1990-05-01');
    await field(page, 'Email').fill('web-e2e-explorer@example.com');
    await page.getByTestId('register-submit').click();
    await expect(page.getByTestId('register-error')).toContainText('An account with this email already exists.');
    await expect(page.getByTestId('register-error').getByRole('link', { name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveURL(/\/en\/register$/);
  });

  });

  test('the API itself refuses an under-18 registration (not only the form)', async () => {
    const api = await request.newContext({ baseURL: API, extraHTTPHeaders: headers });
    const dob = new Date();
    dob.setFullYear(dob.getFullYear() - 17);
    const res = await api.post('/v1/auth/register', {
      data: { accountType: 'explorer', email: `web-e2e-minor-${Date.now()}@example.com`, password, displayName: 'Minor', dateOfBirth: dob.toISOString().slice(0, 10), client: 'web' },
    });
    expect([403, 422]).toContain(res.status());
    expect((await res.json()).code).toBe('AGE_REQUIREMENT_NOT_MET');
    await api.dispose();
  });
});
