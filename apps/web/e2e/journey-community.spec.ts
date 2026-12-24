import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from './fixtures';
import { browserFor, get, newAccount, post, seedPublishedActivity, type Device } from './support/seed';

const PNG = readFileSync(resolve(process.cwd(), '../mobile/.maestro/assets/verification-document.png'));

/**
 * J5a (community) through the real UI: an explorer finds a club from its activity, follows and
 * mutes it, asks to join an approval-mode community, the club approves in C14, the new member posts
 * with an image (in review, visible only to the author), likes the club's post in the feed and
 * comments. A club account never gets follow or join controls. The API is checked along the way.
 */
test.describe('J5a: community', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(180_000);

  test('follow, request to join, approval, post with media in review, like, comment', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`Community ${Date.now().toString(36)}`);
    await club.owner.api.patch(`/v1/clubs/${club.clubId}/settings`, { data: { membershipMode: 'approval' } }).then((r) => expect(r.ok()).toBe(true));
    const clubPost = await post<{ id: string }>(club.owner.api, '/v1/posts', { body: 'Welcome to our wall!', visibility: 'public', actingClubId: club.clubId, mediaIds: [] });

    const explorer = await newAccount('explorer', 'J5 Member');
    const ctx = await browserFor(browser, device, explorer);
    const page = await ctx.newPage();

    // --- E03 → E06: follow, mute, request to join ------------------------------------------------------
    await page.goto(`/en/activities/${club.activityId}`);
    await page.getByTestId('activity-club').click();
    await page.waitForURL(/\/en\/clubs\/[0-9a-f-]{36}$/);
    await page.getByTestId('club-follow').click();
    await expect(page.getByTestId('club-unfollow')).toBeVisible();
    await page.getByTestId('club-mute').click();
    await expect(page.getByTestId('club-mute')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('club-mute').click();
    await expect(page.getByTestId('club-mute')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('club-join')).toHaveText('Request to join');
    await page.getByTestId('club-join').click();
    await expect(page.getByTestId('club-withdraw')).toBeVisible();

    // --- C14: the club approves --------------------------------------------------------------------------
    const clubCtx = await browserFor(browser, device, club.owner);
    const clubPage = await clubCtx.newPage();
    await clubPage.goto(`/en/club/${club.clubId}/members`);
    await clubPage.getByTestId('membership-request').filter({ hasText: 'J5 Member' }).getByTestId('membership-approve').click();
    await expect(clubPage.getByTestId('member').filter({ hasText: 'J5 Member' })).toBeVisible();

    // A club account gets no follow or join controls (clubs never follow or join clubs).
    await clubPage.goto(`/en/clubs/${club.clubId}`);
    await expect(clubPage.getByTestId('clubs-cant-follow')).toBeVisible();
    await expect(clubPage.getByTestId('club-follow')).toHaveCount(0);
    await expect(clubPage.getByTestId('club-join')).toHaveCount(0);

    // --- E06 posts: the new member posts with an image (E13) -------------------------------------------
    await page.reload();
    await expect(page.getByTestId('club-leave')).toBeVisible();
    await page.goto(`/en/clubs/${club.clubId}?tab=posts`);
    await page.getByTestId('compose-open').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('What’s on your mind?').fill('First time on the wheel, it was great.');
    await expect(dialog.getByTestId('visibility-members')).toHaveAttribute('data-state', 'on');
    await dialog.getByLabel('Add an image', { exact: true }).setInputFiles({ name: 'bowl.png', mimeType: 'image/png', buffer: PNG });
    await expect(dialog.getByText('In review', { exact: false })).toBeVisible({ timeout: 20_000 });
    await dialog.getByTestId('compose-publish').click();
    const mine = page.getByTestId('post').filter({ hasText: 'First time on the wheel' });
    await expect(mine.getByTestId('media-in-review')).toBeVisible();

    // Media stays private until moderated: the club's staff see the post but not the image.
    const memberPosts = await get<{ data: { id: string; body: string; media: { url: string | null }[] }[] }>(club.owner.api, `/v1/clubs/${club.clubId}/posts`);
    const asStaff = memberPosts.data.find((p) => p.body.startsWith('First time on the wheel'));
    expect(asStaff).toBeTruthy();
    expect(asStaff!.media.every((x) => !x.url)).toBe(true);

    // --- E11 → E12: like the club's post in the feed (optimistic), then comment ---------------------------
    await page.goto('/en/community');
    const clubCard = page.getByTestId('post').filter({ hasText: 'Welcome to our wall!' });
    await clubCard.getByTestId('post-like').click();
    await expect(clubCard.getByTestId('post-like-count')).toHaveText('1 likes');
    await expect(clubCard.getByTestId('post-like')).toHaveAttribute('aria-pressed', 'true');
    await clubCard.getByTestId('post-open').click();
    await page.waitForURL(new RegExp(`/en/posts/${clubPost.id}$`));
    await page.getByLabel('Add a comment').fill('See you on Thursday!');
    await page.getByTestId('comment-send').click();
    await expect(page.getByTestId('comment').filter({ hasText: 'See you on Thursday!' })).toBeVisible();
    const seen = await get<{ likeCount: number; commentCount: number }>(club.owner.api, `/v1/posts/${clubPost.id}`);
    expect(seen).toMatchObject({ likeCount: 1, commentCount: 1 });

    await Promise.all([ctx.close(), clubCtx.close()]);
  });
});
