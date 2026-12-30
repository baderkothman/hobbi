import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { statePath } from './global-setup';
import { browserFor, get, newAccount, post, seedPublishedActivity, type Device } from './support/seed';

/**
 * The UI-UX enhancement pass (docs/UI-UX-Improvement-Plan.md): one state and one next action on the
 * activity page and cards (P0/P1.1), Next up on Bookings (P1.5), the club's sessions week and batch
 * decisions (P3.3, P3.4), the admin case beside the queue (P4.1), and axe on the screens it touched
 * (P5.1: serious and critical violations fail).
 */
async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(blocking.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) → ${v.nodes[0]?.target.join(' ')}`), `${label} axe`).toEqual([]);
}

test.describe('UI-UX enhancements', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(180_000);

  test('explorer: own state on the activity page and card, then Next up with the ticket', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`UX state ${Date.now().toString(36)}`);
    const me = await newAccount('explorer', 'UX Explorer');
    const ctx = await browserFor(browser, device, me);
    const page = await ctx.newPage();

    await page.goto(`/en/activities/${club.activityId}`);
    await expect(page.getByTestId('participation')).toHaveAttribute('data-state', 'open');
    await axe(page, 'activity (open)');
    await page.getByTestId('request-booking').click();
    await page.getByTestId('send-booking').click();
    await expect(page.getByTestId('booking-sent')).toBeVisible();

    // Reloading shows where they stand instead of "Request to book" again (F1).
    await page.reload();
    const panel = page.getByTestId('participation');
    await expect(panel).toHaveAttribute('data-state', 'pending');
    await expect(panel).toContainText('Pending');
    await expect(panel.getByRole('link', { name: 'View request' })).toBeVisible();
    await expect(page.getByTestId('request-booking')).toHaveCount(0);
    await expect(page.getByTestId('session-option').first()).toContainText('Pending');

    // The card in search says the same.
    await page.goto(`/en/discover?q=${encodeURIComponent(club.title)}`);
    await expect(page.getByTestId('activity-card').filter({ hasText: club.title })).toContainText('Pending');

    // The club approves: the page offers the ticket, and Bookings puts it first (the session is in 26 h).
    const mine = await get<{ data: { id: string }[] }>(me.api, '/v1/me/bookings');
    await post(club.owner.api, `/v1/bookings/${mine.data[0]!.id}/approve`);
    await page.goto(`/en/activities/${club.activityId}`);
    await expect(page.getByTestId('participation')).toHaveAttribute('data-state', 'approved');
    await expect(page.getByRole('link', { name: 'View ticket' })).toBeVisible();
    await page.goto('/en/bookings');
    await expect(page.getByTestId('next-up-booking')).toContainText(club.title);
    await page.getByTestId('next-up-ticket').click();
    await page.waitForURL(/\/en\/bookings\/[0-9a-f-]{36}\/ticket$/);
    await page.goto('/en/bookings');
    await axe(page, 'bookings');

    // Verified is explained where trust is decided.
    await page.goto(`/en/activities/${club.activityId}`);
    await page.getByTestId('verified-explain').click();
    await expect(page.getByTestId('verified-explanation')).toContainText('identity and registration documents');

    // Arabic: right to left, and still no blocking violations.
    await page.goto(`/ar/activities/${club.activityId}`);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByTestId('participation')).toHaveAttribute('data-state', 'approved');
    await axe(page, 'activity (ar)');
    await page.goto('/ar/discover');
    await expect(page.getByTestId('activity-card').first()).toBeVisible();
    await axe(page, 'discover (ar)');
    await ctx.close();
  });

  test('club: sessions week with live counts, and batch approval', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`UX club ${Date.now().toString(36)}`);
    const start = new Date(Date.now() + 26 * 3_600_000);
    const session = await post<{ id: string }>(club.owner.api, `/v1/activities/${club.activityId}/sessions`, {
      startsAt: start.toISOString().replace(/\.\d+Z$/, 'Z'),
      endsAt: new Date(start.getTime() + 90 * 60_000).toISOString().replace(/\.\d+Z$/, 'Z'),
      timezone: 'Europe/Budapest',
      capacity: 4,
    });
    const [a, b, c] = [await newAccount('explorer', 'Batch Ann'), await newAccount('explorer', 'Batch Ben'), await newAccount('explorer', 'Batch Cy')];
    for (const x of [a, b, c]) await post(x.api, `/v1/sessions/${session.id}/bookings`, {});

    const ctx = await browserFor(browser, device, club.owner);
    const page = await ctx.newPage();
    await page.goto(`/en/club/${club.clubId}/sessions`);
    const card = page.getByTestId('club-session').filter({ hasText: '3 of 4 booked' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('Pending');
    await axe(page, 'club sessions');

    await page.goto(`/en/club/${club.clubId}/bookings?status=pending&session=${session.id}`);
    await expect(page.getByTestId('booking-request')).toHaveCount(3);
    await page.getByRole('checkbox', { name: 'Select the request from Batch Ann' }).click();
    await page.getByRole('checkbox', { name: 'Select the request from Batch Ben' }).click();
    await expect(page.getByTestId('batch-bar')).toContainText('2 selected');
    await page.getByTestId('batch-approve').click();
    await expect(page.getByText('2 approved')).toBeVisible();
    await expect(page.getByTestId('booking-request')).toHaveCount(1);
    // Let the toast finish fading in: mid-animation, axe measures its text at partial opacity.
    await expect(page.locator('[data-sonner-toast]').filter({ hasText: '2 approved' })).toHaveCSS('opacity', '1');
    await axe(page, 'club requests');
    const approved = await get<{ data: { explorer: { displayName: string } | null }[] }>(club.owner.api, `/v1/clubs/${club.clubId}/bookings?status=approved&sessionId=${session.id}`);
    expect(approved.data.map((x) => x.explorer?.displayName).sort()).toEqual(['Batch Ann', 'Batch Ben']);
    await ctx.close();
  });

  test.describe('admin', () => {
    test.use({ storageState: statePath('admin') });

    test('the case opens beside the queue on wide screens, with its age', async ({ page }) => {
      // A report about a person goes straight to the admins (reports inside a club community go to the club first, Q-40).
      const [reporter, target] = [await newAccount('explorer', 'UX Reporter'), await newAccount('explorer', 'UX Target')];
      const targetId = (await get<{ id: string }>(target.api, '/v1/me')).id;
      const report = await post<{ id: string }>(reporter.api, '/v1/reports', { targetType: 'user', targetId, reason: 'scam', details: 'UX split view check.' });
      await page.setViewportSize({ width: 1440, height: 900 });
      // The shared e2e database keeps a long queue, so open the case beside it directly (the row click sets the same URL).
      // Reports about a person go straight to the admins as escalated (Q-40).
      await page.goto(`/en/admin/reports?status=escalated&type=user&case=${report.id}`);
      const pane = page.getByTestId('admin-report-case');
      await expect(pane).toContainText('UX split view check.');
      await expect(pane).toContainText('Waiting');
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await axe(page, 'admin reports');
    });
  });
});
