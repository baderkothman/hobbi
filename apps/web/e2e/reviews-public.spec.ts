import { expect, test } from './fixtures';
import { addSession, browserFor, get, newAccount, post, seedPublishedActivity, type Device } from './support/seed';
import { endSession } from './support/time-travel';

/**
 * E03, E06, E16 completions: the club's reviews (with its reply) on the activity page and in the
 * club's Reviews tab, and a person's posts on their profile.
 */
test.describe('Public reviews and person posts', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(120_000);

  test('reviews on E03 and E06; posts on E16', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`RV Club ${Date.now()}`);
    const author = await newAccount('explorer', 'RV Reviewer');
    const sessionId = await addSession(club.owner, club.activityId, 30);
    const booking = await post<{ id: string }>(author.api, `/v1/sessions/${sessionId}/bookings`, {});
    await post(club.owner.api, `/v1/bookings/${booking.id}/approve`);
    await endSession(sessionId);
    const review = await post<{ id: string }>(author.api, `/v1/bookings/${booking.id}/review`, { rating: 4, body: 'Patient coaches.' });
    await club.owner.api.put(`/v1/reviews/${review.id}/reply`, { data: { body: 'Thank you!' } }).then((r) => expect(r.ok()).toBe(true));
    await post(author.api, '/v1/posts', { body: 'First climb done.', visibility: 'public' });
    const authorId = (await get<{ id: string }>(author.api, '/v1/me')).id;

    const viewer = await newAccount('explorer', 'RV Viewer');
    const ctx = await browserFor(browser, device, viewer);
    const page = await ctx.newPage();

    await page.goto(`/en/activities/${club.activityId}`);
    const onActivity = page.getByTestId('public-reviews');
    await expect(onActivity.getByTestId('public-reviews-summary')).toContainText('1 reviews');
    await expect(onActivity.getByTestId('public-review')).toContainText('Patient coaches.');
    await expect(onActivity.getByTestId('public-review-reply')).toContainText('Thank you!');

    await page.goto(`/en/clubs/${club.clubId}?tab=reviews`);
    await expect(page.getByTestId('public-review')).toHaveCount(1);
    await expect(page.getByTestId('public-review')).toContainText('RV Reviewer');

    await page.goto(`/en/people/${authorId}`);
    await expect(page.getByText('First climb done.')).toBeVisible();
    await ctx.close();
  });
});
