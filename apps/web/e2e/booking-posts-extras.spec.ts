import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from './fixtures';
import { addSession, browserFor, get, newAccount, post, seedPublishedActivity, type Device } from './support/seed';

const PNG = readFileSync(resolve(process.cwd(), '../mobile/.maestro/assets/verification-document.png'));

/** E08 shows the club's announcements for the session (G-10 interim); E13 posts more than one image. */
test.describe('Booking announcements and multi-image posts', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(120_000);

  test('E08 announcement, E13 two images', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`Extras ${Date.now()}`);
    const explorer = await newAccount('explorer', 'Extras Explorer');
    const sessionId = await addSession(club.owner, club.activityId, 2 * 24 * 60);
    const booking = await post<{ id: string }>(explorer.api, `/v1/sessions/${sessionId}/bookings`, {});
    await post(club.owner.api, `/v1/bookings/${booking.id}/approve`);
    await post(club.owner.api, `/v1/sessions/${sessionId}/announcements`, { message: 'Bring warm clothes.' });

    const ctx = await browserFor(browser, device, explorer);
    const page = await ctx.newPage();
    await page.goto(`/en/bookings/${booking.id}`);
    await expect(page.getByTestId('session-announcement')).toContainText('Bring warm clothes.');

    // E13: two images in one post.
    await page.goto('/en/community');
    await page.getByTestId('compose-open').click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#compose-body').fill('Two views from the top.');
    await dialog.locator('input[type="file"]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
    await expect(dialog.getByTestId('compose-media-count')).toContainText('1 of 10');
    await dialog.locator('input[type="file"]').setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: PNG });
    await expect(dialog.getByTestId('compose-media-count')).toContainText('2 of 10');
    await dialog.getByTestId('compose-publish').click();
    await expect(dialog).toHaveCount(0);
    const me = await get<{ id: string }>(explorer.api, '/v1/me');
    const posts = await get<{ data: { body: string; media: unknown[] }[] }>(explorer.api, `/v1/users/${me.id}/posts`);
    expect(posts.data.find((p) => p.body === 'Two views from the top.')?.media).toHaveLength(2);
    await ctx.close();
  });
});
