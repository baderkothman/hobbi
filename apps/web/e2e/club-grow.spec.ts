import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from './fixtures';
import { addSession, browserFor, get, newAccount, post, seedPublishedActivity, type Device } from './support/seed';

const PNG = readFileSync(resolve(process.cwd(), '../mobile/.maestro/assets/verification-document.png'));

/**
 * Club community and growth on the web (C13, C15, C17, C19, C20, C22, C23), with a fresh verified
 * club whose subscription is active. Each action is checked through the API as the other side sees it.
 */
test.describe('Club community and growth', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(180_000);

  test('C15 post as the club, pin, hide; story; C17 audience', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`CG Community ${Date.now()}`);
    const member = await newAccount('explorer', 'CG Member');
    const bystander = await newAccount('explorer', 'CG Fan');
    const membership = await post<{ id: string; status: string }>(member.api, `/v1/clubs/${club.clubId}/membership-requests`);
    if (membership.status === 'pending') await post(club.owner.api, `/v1/membership-requests/${membership.id}/approve`);
    const memberPost = (await post<{ id: string }>(member.api, '/v1/posts', { body: 'Who is in for Sunday?', visibility: 'public', communityClubId: club.clubId })).id;
    await bystander.api.put(`/v1/clubs/${club.clubId}/follow`).then((r) => expect(r.ok()).toBe(true));

    const ctx = await browserFor(browser, device, club.owner);
    const page = await ctx.newPage();
    await page.goto(`/en/club/${club.clubId}/community`);

    // Post as the club.
    await page.getByTestId('compose-open').click();
    await page.getByRole('dialog').locator('#compose-body').fill('Season opening on Saturday!');
    await page.getByTestId('visibility-public').click();
    await page.getByTestId('compose-publish').click();
    const clubPost = page.getByTestId('club-post').filter({ hasText: 'Season opening on Saturday!' });
    await expect(clubPost).toBeVisible();
    const posts = await get<{ data: { id: string; body: string; club: { id: string } | null; pinned: boolean; status: string }[] }>(bystander.api, `/v1/clubs/${club.clubId}/posts`);
    expect(posts.data.find((p) => p.body === 'Season opening on Saturday!')?.club?.id).toBe(club.clubId);

    // Pin the member's post: it moves first and shows as pinned.
    const row = page.getByTestId('club-post').filter({ hasText: 'Who is in for Sunday?' });
    await row.getByTestId('club-post-pin').click();
    await expect(row.getByTestId('club-post-pin')).toHaveText('Unpin');
    await expect(page.getByTestId('club-post').first()).toContainText('Who is in for Sunday?');
    expect((await get<{ pinned: boolean }>(bystander.api, `/v1/posts/${memberPost}`)).pinned).toBe(true);

    // Hide it: gone for others, still listed for the moderator; then show it again.
    await row.getByTestId('club-post-hide').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Hide' }).click();
    await expect(row).toHaveAttribute('data-status', 'hidden');
    expect((await bystander.api.get(`/v1/posts/${memberPost}`)).status()).toBe(404);
    await row.getByTestId('club-post-unhide').click();
    await expect(row).toHaveAttribute('data-status', 'active');
    expect((await bystander.api.get(`/v1/posts/${memberPost}`)).status()).toBe(200);

    // A story as the club, listed and then deleted.
    await page.getByTestId('club-stories').locator('input[type="file"]').setInputFiles({ name: 'wall.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('club-story-publish')).toBeEnabled();
    await page.getByTestId('club-stories').getByLabel('Caption (optional)').fill('New problems set');
    await page.getByTestId('club-story-publish').click();
    await expect(page.getByTestId('club-story')).toHaveCount(1);
    await expect(page.getByTestId('club-story')).toContainText('New problems set');
    await page.getByTestId('club-story-delete').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByTestId('club-story')).toHaveCount(0);

    // C17: the follower is listed and counted.
    await page.goto(`/en/club/${club.clubId}/audience`);
    await expect(page.getByTestId('audience-follower').filter({ hasText: 'CG Fan' })).toBeVisible();
    await expect(page.getByTestId('audience-total')).toContainText('1');
    await ctx.close();
  });

  test('C19/C20 campaigns, C13 broadcast, C22 analytics, C23 exports', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`CG Grow ${Date.now()}`);
    const fan = await newAccount('explorer', 'CG Follower');
    await fan.api.put(`/v1/clubs/${club.clubId}/follow`).then((r) => expect(r.ok()).toBe(true));
    const participant = await newAccount('explorer', 'CG Participant');
    const sessionId = await addSession(club.owner, club.activityId, 3 * 24 * 60);
    const booking = await post<{ id: string }>(participant.api, `/v1/sessions/${sessionId}/bookings`, {});
    await post(club.owner.api, `/v1/bookings/${booking.id}/approve`);

    const ctx = await browserFor(browser, device, club.owner);
    const page = await ctx.newPage();

    // C20: a draft, then sent now.
    await page.goto(`/en/club/${club.clubId}/campaigns`);
    await page.getByTestId('campaign-new').click();
    await page.getByTestId('campaign-title').fill('Open day');
    await page.getByTestId('campaign-body').fill('Free taster session on Saturday.');
    await page.getByTestId('campaign-save').click();
    await page.waitForURL(/\/campaigns\/[0-9a-f-]{36}$/);
    await expect(page.getByText('Draft saved')).toBeVisible();
    const sentId = page.url().split('/').pop()!;
    await page.getByTestId('campaign-send').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Send now' }).click();
    await expect(page.getByTestId('campaign-readonly')).toBeVisible();
    await expect.poll(async () => (await get<{ status: string }>(club.owner.api, `/v1/campaigns/${sentId}`)).status, { timeout: 20_000 }).toBe('sent');
    await expect
      .poll(async () => JSON.stringify(await get<object>(fan.api, '/v1/notifications?limit=20')), { timeout: 20_000 })
      .toContain('Open day');

    // A second campaign scheduled, then cancelled; a third deleted as a draft.
    await page.goto(`/en/club/${club.clubId}/campaigns/new`);
    await page.getByTestId('campaign-title').fill('Later news');
    await page.getByTestId('campaign-body').fill('Coming soon.');
    await page.getByTestId('campaign-save').click();
    await page.waitForURL(/\/campaigns\/[0-9a-f-]{36}$/);
    const scheduledId = page.url().split('/').pop()!;
    await page.getByTestId('campaign-schedule').click();
    await expect(page.getByTestId('campaign-cancel')).toBeVisible();
    expect((await get<{ status: string }>(club.owner.api, `/v1/campaigns/${scheduledId}`)).status).toBe('scheduled');
    await page.getByTestId('campaign-cancel').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel sending' }).click();
    await expect.poll(async () => (await get<{ status: string }>(club.owner.api, `/v1/campaigns/${scheduledId}`)).status).toBe('cancelled');

    await page.goto(`/en/club/${club.clubId}/campaigns/new`);
    await page.getByTestId('campaign-title').fill('Typo');
    await page.getByTestId('campaign-body').fill('Draft to delete.');
    await page.getByTestId('campaign-save').click();
    await page.waitForURL(/\/campaigns\/[0-9a-f-]{36}$/);
    const draftId = page.url().split('/').pop()!;
    await page.getByTestId('campaign-delete').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete draft' }).click();
    await page.waitForURL(/\/campaigns$/);
    expect((await club.owner.api.get(`/v1/campaigns/${draftId}`)).status()).toBe(404);
    await expect(page.getByTestId('campaign')).toHaveCount(2);

    // C13: from the activity's schedule, a message to its participants.
    await page.goto(`/en/club/${club.clubId}/activities/${club.activityId}/schedule`);
    await page.getByTestId('activity-broadcast').click();
    await page.waitForURL(/\/broadcast\?activityId=/);
    await page.getByTestId('broadcast-body').fill('Bring your own chalk, please.');
    await page.getByTestId('broadcast-send').click();
    await expect(page.getByText('Sent to 1 participants')).toBeVisible();
    const conversations = await get<{ data: { id: string }[] }>(participant.api, '/v1/conversations');
    const threads = await Promise.all(conversations.data.map((c) => get<object>(participant.api, `/v1/conversations/${c.id}/messages`)));
    expect(JSON.stringify(threads)).toContain('Bring your own chalk, please.');

    // C22: the booking is counted.
    await page.goto(`/en/club/${club.clubId}/analytics`);
    await expect(page.getByTestId('analytics-requested')).toContainText(/[1-9]/);
    await expect(page.getByTestId('analytics-followers')).toContainText('1');

    // C23: the bookings CSV downloads with the participant in it.
    await page.goto(`/en/club/${club.clubId}/exports`);
    await page.getByTestId('range-to').fill(new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10));
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-bookings').click()]);
    expect(download.suggestedFilename()).toMatch(/\.csv$/);
    const csv = readFileSync((await download.path())!, 'utf8');
    expect(csv).toContain('CG Participant');
    await ctx.close();
  });
});
