import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { statePath } from './global-setup';
import { adminApi, get, newAccount, post, seedPublishedActivity } from './support/seed';

type AuditPage = { data: { action: string; targetId: string }[] };

/** Fills an admin reason dialog: the confirm stays disabled below the API's 3 characters. */
async function confirmWithReason(page: Page, confirm: string, reason: string) {
  const dialog = page.getByRole('alertdialog');
  const button = dialog.getByRole('button', { name: confirm });
  await dialog.getByRole('textbox').fill('ab');
  await expect(button).toBeDisabled();
  await dialog.getByRole('textbox').fill(reason);
  await button.click();
  await expect(dialog).toHaveCount(0);
}

/**
 * The admin console beyond the queues (AD01–AD06, AD13–AD15), with fresh accounts and clubs only:
 * the shared fixtures are never suspended. Each action is checked in the UI and through the API.
 */
test.describe('Admin console', () => {
  test.use({ storageState: statePath('admin') });
  test.setTimeout(180_000);

  test('AD01 dashboard: queues open their lists, totals, daily stats', async ({ page }) => {
    await page.goto('/en/admin');
    await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
    const admin = await adminApi();
    const dashboard = await get<{ totals: { clubs: number } }>(admin, '/v1/admin/dashboard');
    await admin.dispose();
    await expect(page.getByTestId('admin-total-clubs')).toContainText('Clubs');
    expect(Number((await page.getByTestId('admin-total-clubs').locator('span').last().textContent())?.replace(/\D/g, ''))).toBeGreaterThanOrEqual(dashboard.totals.clubs);
    // 30 days by default, newest first, with a totals row.
    await expect(page.getByTestId('admin-stats').locator('tbody tr')).toHaveCount(31);
    await expect(page.getByTestId('admin-stats-total')).toBeVisible();
    await page.getByTestId('admin-queue-reports').click();
    await page.waitForURL(/\/en\/admin\/reports$/);
  });

  test('AD02/AD03 find a person, suspend and restore, audit log', async ({ page }) => {
    const name = `AD Person ${Date.now()}`;
    const person = await newAccount('explorer', name);
    const id = (await get<{ id: string }>(person.api, '/v1/me')).id;

    await page.goto('/en/admin/users');
    await page.getByTestId('admin-users-search').fill(name);
    await page.waitForURL(/q=AD/);
    const row = page.getByTestId('admin-user').filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await row.click();
    await page.waitForURL(new RegExp(`/admin/users/${id}$`));
    await expect(page.getByTestId('admin-user-profile')).toContainText(person.email);

    await page.getByTestId('admin-user-suspend').click();
    await confirmWithReason(page, 'Suspend', 'Spam accounts (admin console test).');
    await expect(page.getByText('Account suspended')).toBeVisible();
    await expect(page.getByTestId('admin-user-restore')).toBeVisible();
    expect((await person.api.get('/v1/me')).status()).toBe(401);

    await page.getByTestId('admin-user-restore').click();
    await confirmWithReason(page, 'Restore', 'Appeal accepted.');
    await expect(page.getByTestId('admin-user-suspend')).toBeVisible();
    const admin = await adminApi();
    expect((await get<{ status: string }>(admin, `/v1/admin/users/${id}`)).status).toBe('active');

    // AD15, opened for this person: both actions are on record.
    await page.getByTestId('admin-user-audit').click();
    await page.waitForURL(new RegExp(`/admin/audit-logs\\?targetId=${id}$`));
    await expect(page.getByTestId('audit-action').filter({ hasText: 'admin.user.suspended' })).toBeVisible();
    await expect(page.getByTestId('audit-action').filter({ hasText: 'admin.user.restored' })).toBeVisible();
    const audit = await get<AuditPage>(admin, `/v1/admin/audit-logs?targetId=${id}`);
    expect(audit.data.map((e) => e.action)).toEqual(expect.arrayContaining(['admin.user.suspended', 'admin.user.restored']));
    await admin.dispose();

    // The status filter narrows the list.
    await page.goto(`/en/admin/users?status=suspended&q=${encodeURIComponent(name)}`);
    await expect(page.getByText('No accounts match')).toBeVisible();
  });

  test('AD04/AD05 club: subscription, campaigns, suspension; AD06 unpublish; AD13, AD14', async ({ page }) => {
    const name = `AD Club ${Date.now()}`;
    const club = await seedPublishedActivity(name);
    const visitor = await newAccount('explorer', 'AD Visitor');
    const admin = await adminApi();
    const clubName = (await get<{ name: string }>(admin, `/v1/admin/clubs/${club.clubId}`)).name;

    await page.goto('/en/admin/clubs');
    await page.getByTestId('admin-clubs-search').fill(clubName);
    const row = page.getByTestId('admin-club').filter({ hasText: clubName });
    await expect(row).toHaveCount(1);
    await row.click();
    await page.waitForURL(new RegExp(`/admin/clubs/${club.clubId}$`));

    // The seeded club has an active subscription, so it can run campaigns; AD13 shows them for this club.
    await post(club.owner.api, `/v1/clubs/${club.clubId}/campaigns`, { type: 'announcement', audience: 'followers', title: 'AD13 test', body: 'Season opening.' });
    await page.getByRole('link', { name: 'Campaigns' }).last().click();
    await page.waitForURL(new RegExp(`/admin/campaigns\\?clubId=${club.clubId}$`));
    await expect(page.getByTestId('admin-campaign')).toHaveCount(1);
    await expect(page.getByTestId('admin-campaign')).toContainText('AD13 test');

    // Subscription, recorded by hand with a note of at least 3 characters (Q-07). Give it a period end first.
    await admin.put(`/v1/admin/clubs/${club.clubId}/subscription`, { data: { status: 'active', currentPeriodEnd: '2027-06-30T00:00:00Z', note: 'Paid for six months.' } }).then((r) => expect(r.ok()).toBe(true));
    const periodEndBefore = (await get<{ currentPeriodEnd: string | null }>(club.owner.api, `/v1/clubs/${club.clubId}/subscription`)).currentPeriodEnd;
    expect(periodEndBefore).toBeTruthy();
    await page.goto(`/en/admin/clubs/${club.clubId}`);
    const sub = page.getByTestId('admin-club-subscription');
    await sub.getByTestId('admin-sub-status').click();
    await page.getByRole('option', { name: 'Past due' }).click();
    await sub.getByTestId('admin-sub-note').fill('ok');
    await expect(sub.getByTestId('admin-sub-save')).toBeDisabled();
    await sub.getByTestId('admin-sub-note').fill('Bank transfer bounced.');
    await sub.getByTestId('admin-sub-save').click();
    await expect(page.getByText('Subscription saved')).toBeVisible();
    const subs = await get<{ data: { club: { id: string }; status: string; currentPeriodEnd: string | null }[] }>(admin, '/v1/admin/subscriptions?status=past_due&limit=100');
    const saved = subs.data.find((s) => s.club.id === club.clubId);
    expect(saved?.status).toBe('past_due');
    // A status-only change keeps the recorded period end (fields left out are kept).
    expect(saved?.currentPeriodEnd).toBe(periodEndBefore);
    await page.goto('/en/admin/subscriptions?status=past_due');
    await expect(page.getByTestId('admin-subscription').filter({ hasText: clubName })).toBeVisible();

    // AD06: unpublish locks the activity and takes it out of discovery.
    await page.goto(`/en/admin/activities?clubId=${club.clubId}`);
    const activity = page.getByTestId('admin-activity').filter({ hasText: name });
    await expect(activity).toHaveCount(1);
    await activity.getByTestId('admin-activity-unpublish').click();
    await confirmWithReason(page, 'Unpublish', 'Misleading description.');
    await expect(activity.getByTestId('admin-activity-locked')).toBeVisible();
    await expect(activity.getByTestId('admin-activity-unpublish')).toHaveCount(0);
    expect((await visitor.api.get(`/v1/activities/${club.activityId}`)).status()).toBe(404);

    // Suspension hides the club; restoring brings it back.
    await page.goto(`/en/admin/clubs/${club.clubId}`);
    await page.getByTestId('admin-club-suspend').click();
    await confirmWithReason(page, 'Suspend', 'Unsafe venue reported.');
    await expect(page.getByText('Club suspended')).toBeVisible();
    expect((await visitor.api.get(`/v1/clubs/${club.clubId}`)).status()).toBe(404);
    await page.getByTestId('admin-club-restore').click();
    await confirmWithReason(page, 'Restore', 'Venue inspected.');
    await expect(page.getByTestId('admin-club-suspend')).toBeVisible();
    expect((await visitor.api.get(`/v1/clubs/${club.clubId}`)).status()).toBe(200);

    const audit = await get<AuditPage>(admin, `/v1/admin/audit-logs?targetId=${club.clubId}`);
    expect(audit.data.map((e) => e.action)).toEqual(expect.arrayContaining(['admin.club.suspended', 'admin.club.restored']));
    await page.getByTestId('admin-club-audit').click();
    await expect(page.getByTestId('audit-action').filter({ hasText: 'admin.club.suspended' })).toBeVisible();
    await admin.dispose();
  });
});
