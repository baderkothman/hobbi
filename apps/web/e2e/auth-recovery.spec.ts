import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { API } from './global-setup';
import { browserFor, get, newAccount, post, seedPublishedActivity, type Device } from './support/seed';
import { mailedLink } from './support/outbox';

const password = process.env.E2E_PASSWORD ?? '';
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });

/**
 * A04/A05 (password reset through the emailed link) and A07 (manager invitation, signed out first),
 * plus C02: the new manager switches between their clubs. Links come from the e2e API's mail outbox.
 * UI sign-in is not run on WebKit (G-21).
 */
test.describe('Account recovery and invitations', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(180_000);

  test('A04 request a link, A05 set a new password, sign in with it', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit refuses Secure cookies over http://localhost (G-21)');
    const person = await newAccount('explorer', 'A05 Forgetful');
    const fresh = `${password}-r${Date.now() % 1000}`;

    await page.goto('/en/sign-in');
    await page.getByTestId('sign-in-forgot').click();
    await page.waitForURL(/\/en\/forgot-password$/);
    // The same answer for an unknown address (BR-ACC-6).
    await page.getByTestId('forgot-email').fill(`nobody-${Date.now()}@example.com`);
    await page.getByTestId('forgot-send').click();
    await expect(page.getByTestId('forgot-sent')).toBeVisible();

    const since = new Date();
    await page.getByTestId('forgot-email').fill(person.email);
    await page.getByTestId('forgot-send').click();
    await expect(page.getByTestId('forgot-sent')).toBeVisible();
    const link = await mailedLink('password-reset', since);

    await page.goto(link);
    await page.waitForURL(/\/en\/reset-password\?token=/);
    await page.getByTestId('reset-password').fill(fresh);
    await page.getByTestId('reset-confirm').fill(`${fresh}x`);
    await page.getByTestId('reset-save').click();
    await expect(page.getByTestId('reset-problem')).toHaveText('The passwords don’t match.');
    await page.getByTestId('reset-confirm').fill(fresh);
    await page.getByTestId('reset-save').click();
    await page.waitForURL(/\/en\/sign-in\?reason=password_changed$/);
    await expect(page.getByText('Your password was changed. Sign in with the new password.')).toBeVisible();

    // Every earlier session ended (BR-ACC-5); the link works once.
    expect((await person.api.get('/v1/me')).status()).toBe(401);
    const again = await person.api.post(`${API}/v1/auth/password/reset`, { data: { token: new URL(link, 'http://x').searchParams.get('token'), password: `${fresh}2` } });
    expect(again.ok()).toBe(false);

    await field(page, 'Email').fill(person.email);
    await field(page, 'Password').fill(fresh);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(/\/en\/discover/);
  });

  test('A07 accept an invitation after signing in; C02 switch clubs', async ({ browser, page, browserName, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    test.skip(browserName === 'webkit', 'WebKit refuses Secure cookies over http://localhost (G-21)');
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`A07 Club ${Date.now()}`);
    const manager = await newAccount('club', 'A07 Manager');
    const own = await post<{ id: string }>(manager.api, '/v1/clubs', { name: `A07 Own ${Date.now()}` });

    const since = new Date();
    await post(club.owner.api, `/v1/clubs/${club.clubId}/manager-invitations`, { email: manager.email, permissions: ['bookings.manage', 'messaging'] });
    const link = await mailedLink('club-invitation', since);

    // Signed out: sign-in first, then back to the same link with its token.
    await page.goto(link);
    await page.waitForURL(/\/en\/sign-in\?next=/);
    await field(page, 'Email').fill(manager.email);
    await field(page, 'Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(/\/en\/club-invitations\/accept\?token=/);
    await page.getByTestId('invite-accept').click();
    await page.waitForURL(new RegExp(`/en/club/${club.clubId}$`));

    const team = await get<{ data: { displayName: string; role: string; permissions: string[] }[] }>(club.owner.api, `/v1/clubs/${club.clubId}/managers`);
    expect(team.data.find((p) => p.displayName === 'A07 Manager')).toMatchObject({ role: 'manager', permissions: ['bookings.manage', 'messaging'] });

    // C02: two clubs now; the switcher opens the other one.
    if (isMobile) await page.getByRole('button', { name: /menu/i }).first().click();
    await page.getByTestId('club-switcher').filter({ visible: true }).selectOption(own.id);
    await page.waitForURL(new RegExp(`/en/club/${own.id}$`));

    // The owner sees the new manager in C24.
    const ownerCtx = await browserFor(browser, device, club.owner);
    const ownerPage = await ownerCtx.newPage();
    await ownerPage.goto(`/en/club/${club.clubId}/team`);
    await expect(ownerPage.getByTestId('team-member').filter({ hasText: 'A07 Manager' })).toBeVisible();
    await expect(ownerPage.getByTestId('team-invitation').filter({ hasText: manager.email }).getByTestId('team-invitation-status')).toHaveText('Accepted');
    await ownerCtx.close();
  });
});
