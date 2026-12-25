import { expect, test } from './fixtures';
import { adminApi, browserFor, get, newAccount, post, seedPublishedActivity, type Device } from './support/seed';

const password = () => process.env.E2E_PASSWORD ?? '';

/**
 * J8 (account lifecycle) through the real UI, with fresh accounts (the shared fixtures are never
 * deleted or suspended). Deletion: a wrong password is refused, then E28 moves the account into the
 * restricted session (A09), where every other screen sends it back, and "Keep my account" restores
 * it. A club owner is refused (`OWNS_CLUBS`). Suspension: the admin suspends a signed-in person and
 * the open page signs out at once with a neutral notice; signing in is refused.
 */
test.describe('J8: account lifecycle', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(120_000);

  test('E28 request deletion, A09 restricted session, cancel', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const person = await newAccount('explorer', 'J8 Leaver');
    const ctx = await browserFor(browser, device, person);
    const page = await ctx.newPage();
    await page.goto('/en/settings/security');

    await page.getByTestId('delete-password').fill('not-the-password');
    await page.getByTestId('delete-account').click();
    await page.getByTestId('delete-account-confirm').click();
    await expect(page.getByTestId('delete-error')).toHaveText('The email or password is incorrect.');
    expect((await get<{ status: string }>(person.api, '/v1/me')).status).toBe('active');

    await page.getByTestId('delete-password').fill(password());
    await page.getByTestId('delete-account').click();
    await page.getByTestId('delete-account-confirm').click();
    await page.waitForURL(/\/en\/account\/pending-deletion$/);
    await expect(page.getByRole('heading', { name: 'Your account is scheduled for deletion' })).toBeVisible();
    const me = await get<{ status: string; deletion: { scheduledFor: string } | null }>(person.api, '/v1/me');
    expect(me.status).toBe('pending_deletion');
    expect(me.deletion?.scheduledFor).toBeTruthy();

    // Any other screen sends the restricted session back here; the API refuses them too.
    await page.goto('/en/bookings');
    await page.waitForURL(/\/en\/account\/pending-deletion$/);
    expect((await person.api.get('/v1/me/bookings')).status()).toBe(403);

    await page.getByRole('button', { name: 'Keep my account' }).click();
    await expect(page.getByText('Deletion cancelled. Your account is active again.')).toBeVisible();
    await page.waitForURL((url) => !url.pathname.includes('pending-deletion'));
    expect((await get<{ status: string }>(person.api, '/v1/me')).status).toBe('active');
    await ctx.close();
  });

  test('a club owner cannot delete the account (OWNS_CLUBS)', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const { owner } = await seedPublishedActivity(`J8 Owner ${Date.now()}`);
    const ctx = await browserFor(browser, device, owner);
    const page = await ctx.newPage();
    await page.goto('/en/settings/security');
    await page.getByTestId('delete-password').fill(password());
    await page.getByTestId('delete-account').click();
    await page.getByTestId('delete-account-confirm').click();
    await expect(page.getByTestId('delete-error')).toHaveText('You own a club with upcoming approved bookings. Cancel them or transfer the club first.');
    expect((await get<{ status: string }>(owner.api, '/v1/me')).status).toBe('active');
    await ctx.close();
  });

  test('suspension signs the open page out with a neutral notice', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const person = await newAccount('explorer', 'J8 Suspended');
    const id = (await get<{ id: string }>(person.api, '/v1/me')).id;
    const ctx = await browserFor(browser, device, person);
    const page = await ctx.newPage();
    await page.goto('/en/settings');
    await expect(page.getByTestId('realtime-status')).toContainText('Connected');

    const admin = await adminApi();
    await post(admin, `/v1/admin/users/${id}/suspend`, { reason: 'Repeated harassment (J8 test).' });
    await admin.dispose();

    await page.waitForURL(/\/en\/sign-in\?reason=suspended$/);
    await expect(page.getByText('This account is suspended.')).toBeVisible();
    expect((await person.api.get('/v1/me')).status()).toBe(401);
    const login = await person.api.post('/v1/auth/login', { data: { email: person.email, password: password(), client: 'web' } });
    expect(login.ok()).toBe(false);
    await ctx.close();
  });
});
