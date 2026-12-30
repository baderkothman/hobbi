import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { statePath } from './global-setup';
import { adminApi, browserFor, get, newAccount, post, seedPublishedActivity, type Account, type Device } from './support/seed';

const meId = (a: Account) => get<{ id: string }>(a.api, '/v1/me').then((x) => x.id);
const status = (api: APIRequestContext, path: string) => api.get(path).then((r) => r.status());

/** Fills E27 and sends it. */
async function report(page: Page, trigger: string, reason: string, details: string) {
  await page.getByTestId(trigger).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId(`report-reason-${reason}`).check();
  await dialog.getByTestId('report-details').fill(details);
  await dialog.getByTestId('report-send').click();
  await expect(page.getByText('Report sent. Thank you, we review every report.')).toBeVisible();
  await expect(dialog).toHaveCount(0);
}

/** Opens a report from AD11, paging with "Load more" because the shared e2e database keeps older reports. */
async function openFromQueue(admin: Page, reportId: string) {
  const link = admin.locator(`a[href$="/admin/reports/${reportId}"]`);
  // The queue grows with every run. "Load more" is disabled while a page loads and removed after the
  // last one, so an unbounded click could wait for a button that never comes back: bound it and retry.
  for (let i = 0; i < 60 && !(await link.isVisible()); i++) {
    const more = admin.getByRole('button', { name: /load more/i });
    if (await more.isVisible()) await more.click({ timeout: 5_000 }).catch(() => undefined);
    else await admin.waitForTimeout(500);
  }
  // AD11 lists it; open it by its link's URL, since "Load more" can still be reflowing the list.
  await expect(link).toBeVisible();
  await admin.goto((await link.getAttribute('href'))!);
  await admin.waitForURL(new RegExp(`/admin/reports/${reportId}$`));
}

/**
 * J7 (safety) through the real UI. Reports: a member reports two posts in a club community (E27);
 * the club hides one and escalates the other in C16 without ever seeing who reported; the admin
 * opens the escalated report in AD11/AD12 (only the admin sees the reporter), removes the post, and
 * its author gets `content.removed`. Blocking: from E16, then E26 lists and undoes it; the blocked
 * side gets 404 and the thread turns read-only, while its messages stay reportable.
 */
test.describe('J7: safety', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(180_000);

  test('report, club hides and escalates, admin removes, author is told', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`J7 Safety ${Date.now()}`);
    const author = await newAccount('explorer', 'J7 Author');
    const reporter = await newAccount('explorer', 'J7 Reporter');
    const bystander = await newAccount('explorer', 'J7 Bystander');
    for (const a of [author, reporter]) {
      const membership = await post<{ id: string; status: string }>(a.api, `/v1/clubs/${club.clubId}/membership-requests`);
      if (membership.status === 'pending') await post(club.owner.api, `/v1/membership-requests/${membership.id}/approve`);
    }
    const hidden = (await post<{ id: string }>(author.api, '/v1/posts', { body: 'Buy cheap followers at my site!', visibility: 'public', communityClubId: club.clubId })).id;
    const removed = (await post<{ id: string }>(author.api, '/v1/posts', { body: 'Something nasty about another member.', visibility: 'public', communityClubId: club.clubId })).id;
    expect(await status(bystander.api, `/v1/posts/${hidden}`)).toBe(200);

    // --- E27: the reporter reports both posts --------------------------------------------------------------
    const ctx = await browserFor(browser, device, reporter);
    const page = await ctx.newPage();
    await page.goto(`/en/posts/${hidden}`);
    await report(page, 'post-report', 'spam', 'Advertising in the community.');
    await page.goto(`/en/posts/${removed}`);
    await report(page, 'post-report', 'harassment', 'Targets another member.');
    // One open report per target.
    const again = await reporter.api.post('/v1/reports', { data: { targetType: 'post', targetId: removed, reason: 'spam' } });
    expect(again.status()).toBe(409);

    // --- C16: the club hides one and escalates the other, never seeing the reporter ---------------------
    const clubCtx = await browserFor(browser, device, club.owner);
    const cp = await clubCtx.newPage();
    await cp.goto(`/en/club/${club.clubId}/reports`);
    const spam = cp.getByTestId('club-report').filter({ hasText: 'Advertising in the community.' });
    const harassment = cp.getByTestId('club-report').filter({ hasText: 'Targets another member.' });
    await expect(spam).toBeVisible();
    await expect(harassment).toBeVisible();
    await expect(cp.getByText('J7 Reporter')).toHaveCount(0);
    await spam.getByTestId('club-report-hide').click();
    await cp.getByRole('alertdialog').getByRole('textbox').fill('Advertising.');
    await cp.getByRole('alertdialog').getByRole('button', { name: 'Hide content' }).click();
    await expect(spam).toHaveCount(0);
    expect(await status(bystander.api, `/v1/posts/${hidden}`)).toBe(404);

    await harassment.getByTestId('club-report-escalate').click();
    await cp.getByRole('alertdialog').getByRole('button', { name: 'Escalate to Hobbi' }).click();
    await expect(harassment).toHaveCount(0);
    await cp.getByRole('tab', { name: 'Escalated' }).click();
    const escalated = cp.getByTestId('club-report').filter({ hasText: 'Targets another member.' });
    await expect(escalated).toContainText('Only the Hobbi team can act on it now.');
    await expect(escalated.getByTestId('club-report-hide')).toHaveCount(0);
    const clubView = await get<{ data: { id: string; targetId: string }[] }>(club.owner.api, `/v1/clubs/${club.clubId}/reports?status=escalated`);
    const reportId = clubView.data.find((r) => r.targetId === removed)!.id;
    expect(JSON.stringify(clubView)).not.toContain('J7 Reporter');

    // --- AD11 → AD12: the admin sees the reporter and removes the post -----------------------------------
    const adminCtx = await browser.newContext({ ...device, storageState: statePath('admin'), locale: 'en-US' });
    const ad = await adminCtx.newPage();
    await ad.goto('/en/admin/reports');
    await openFromQueue(ad, reportId);
    await expect(ad.getByTestId('admin-report-reporter')).toContainText('J7 Reporter');
    await expect(ad.getByTestId('admin-report-target')).toContainText('Something nasty about another member.');
    await ad.getByTestId('admin-report-remove').click();
    await ad.getByTestId('admin-report-reason').fill('Harassment of another member.');
    await ad.getByTestId('admin-report-remove-confirm').click();
    await ad.waitForURL(/\/en\/admin\/reports$/);
    expect(await status(bystander.api, `/v1/posts/${removed}`)).toBe(404);
    const admin = await adminApi();
    expect((await get<{ status: string }>(admin, `/v1/admin/reports/${reportId}`)).status).toBe('actioned');
    await admin.dispose();

    // --- The author is told, without the reporter's name -------------------------------------------------
    const authorCtx = await browserFor(browser, device, author);
    const ap = await authorCtx.newPage();
    await ap.goto('/en/notifications');
    const notice = ap.getByTestId('notification-content.removed').first();
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('Harassment of another member.');
    await expect(ap.getByText('J7 Reporter')).toHaveCount(0);

    await Promise.all([ctx.close(), clubCtx.close(), adminCtx.close(), authorCtx.close()]);
  });

  test('block from E16, read-only thread, report a message, unblock in E26', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const me = await newAccount('explorer', 'J7 Blocker');
    const other = await newAccount('explorer', 'J7 Pest');
    const [myId, otherId] = await Promise.all([meId(me), meId(other)]);
    await other.api.put(`/v1/users/${myId}/follow`).then((r) => expect(r.ok()).toBe(true));
    const conversationId = (await post<{ id: string }>(other.api, '/v1/conversations', { userId: myId })).id;
    await post(other.api, `/v1/conversations/${conversationId}/messages`, { clientMessageId: randomUUID(), body: 'Answer me right now.' });

    const ctx = await browserFor(browser, device, me);
    const page = await ctx.newPage();
    await page.goto(`/en/people/${otherId}`);
    await page.getByTestId('person-block').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Block' }).click();
    await page.waitForURL(/\/en\/settings\/blocked$/);
    await expect(page.getByTestId('blocked-person').filter({ hasText: 'J7 Pest' })).toBeVisible();

    // Each side looks absent to the other; following ended both ways.
    expect(await status(other.api, `/v1/users/${myId}`)).toBe(404);
    expect(await status(me.api, `/v1/users/${otherId}`)).toBe(404);

    // The thread stays readable but read-only, and its messages can still be reported.
    await page.goto(`/en/messages/${conversationId}`);
    // Scoped to the thread: on desktop the inbox pane beside it shows the same text as the preview.
    await expect(page.getByTestId('thread').getByText('Answer me right now.')).toBeVisible();
    await expect(page.getByText('You can’t reply in this conversation.')).toBeVisible();
    await report(page, 'message-report', 'harassment', 'Demanding replies.');

    // E26: unblock. The profile is back, but the follow is not.
    await page.goto('/en/settings');
    await page.getByTestId('settings-blocked').click();
    await page.waitForURL(/\/en\/settings\/blocked$/);
    await page.getByTestId('blocked-person').filter({ hasText: 'J7 Pest' }).getByTestId('unblock').click();
    await expect(page.getByTestId('blocked-person')).toHaveCount(0);
    await expect(page.getByText('You haven’t blocked anyone')).toBeVisible();
    const back = await get<{ viewer: { following: boolean; followsYou: boolean } }>(me.api, `/v1/users/${otherId}`);
    expect(back.viewer.followsYou).toBe(false);

    await ctx.close();
  });
});
