import { expect, test } from './fixtures';
import { addSession, browserFor, cancelBooking, fillSession, get, joinWaitlist, newAccount, seedPublishedActivity, type Device } from './support/seed';
import { expireOffer } from './support/time-travel';

/**
 * J2 (waitlist offer) through the real UI and API. The club side is seeded through the API (its UI is
 * covered by J1); every explorer step on the waitlist goes through the UI. Expiry is the only step
 * that needs time to pass, done with the guarded SQL helper (support/time-travel.ts).
 */
test.describe('J2: waitlist offer', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(120_000);

  test('a full session: join the waitlist, get the offer as a notification, accept it', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`Waitlist accept ${Date.now().toString(36)}`);
    const sessionId = await addSession(club.owner, club.activityId);
    const { holder, bookingId } = await fillSession(sessionId);

    const explorer = await newAccount('explorer', 'J2 Waiter');
    const ctx = await browserFor(browser, device, explorer);
    const page = await ctx.newPage();
    await page.goto(`/en/activities/${club.activityId}`);
    // Pick the full session (the seed's own first session has free seats).
    await page.getByTestId('session-option').filter({ hasText: 'Full' }).click();
    await page.getByRole('button', { name: 'Join waitlist' }).click();
    await expect(page.getByText('You are on the waitlist.', { exact: false })).toBeVisible();

    await page.goto('/en/bookings?tab=waitlist');
    const row = page.getByTestId('waitlist-entry').filter({ hasText: club.title });
    await expect(row).toContainText('Number 1 in line');

    // The seat frees up: the holder cancels, and the offer arrives over realtime.
    await page.goto('/en/discover');
    await cancelBooking(holder, bookingId);
    await expect(page.getByTestId('notifications-count')).toHaveText('1', { timeout: 15_000 });
    await page.getByTestId('notifications-bell').click();
    await page.getByTestId('notification-waitlist.offered').click();
    await page.waitForURL(/\/en\/waitlist\/[0-9a-f-]{36}\?session=[0-9a-f-]{36}$/);
    await expect(page.getByTestId('offer-countdown')).toContainText(/left to decide/);
    await expect(page.getByTestId('offer-countdown')).toContainText(/hr/);

    await page.getByTestId('offer-accept').click();
    await page.waitForURL(/\/en\/bookings\/[0-9a-f-]{36}$/);
    await expect(page.getByText('Pending').first()).toBeVisible();
    const mine = await get<{ data: { status: string; session: { id: string } }[] }>(explorer.api, '/v1/me/bookings?when=upcoming');
    expect(mine.data.find((b) => b.session.id === sessionId)?.status).toBe('pending');
    await ctx.close();
  });

  test('declining an offer passes the spot on and shows its end state', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`Waitlist decline ${Date.now().toString(36)}`);
    const sessionId = await addSession(club.owner, club.activityId);
    const { holder, bookingId } = await fillSession(sessionId);
    const explorer = await newAccount('explorer', 'J2 Decliner');
    await joinWaitlist(explorer, sessionId);
    await cancelBooking(holder, bookingId);

    const ctx = await browserFor(browser, device, explorer);
    const page = await ctx.newPage();
    await page.goto('/en/bookings?tab=waitlist');
    const row = page.getByTestId('waitlist-entry').filter({ hasText: club.title });
    await expect(row).toContainText('Spot offered');
    await row.getByTestId('waitlist-open').click();
    await page.getByTestId('offer-decline').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Decline' }).click();
    await expect(page.getByTestId('offer-end')).toContainText('You declined this spot');
    await ctx.close();
  });

  test('an offer that ran out shows "offer ended", including when Accept races the deadline', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`Waitlist expiry ${Date.now().toString(36)}`);
    const sessionId = await addSession(club.owner, club.activityId);
    const { holder, bookingId } = await fillSession(sessionId);
    const explorer = await newAccount('explorer', 'J2 Late');
    const entryId = await joinWaitlist(explorer, sessionId);
    await cancelBooking(holder, bookingId);

    const ctx = await browserFor(browser, device, explorer);
    const page = await ctx.newPage();
    await page.goto(`/en/waitlist/${entryId}?session=${sessionId}`);
    await expect(page.getByTestId('offer-open')).toBeVisible();

    // The deadline passes while the page is open: the page still shows time left, the API answers
    // OFFER_EXPIRED, and the page switches to the end state.
    await expireOffer(entryId);
    await page.getByTestId('offer-accept').click();
    await expect(page.getByTestId('offer-end')).toContainText('This offer has ended');

    // Reloaded, the entry's deadline is in the past, so the page opens on the end state.
    await page.reload();
    await expect(page.getByTestId('offer-end')).toContainText('This offer has ended');
    await expect(page.getByTestId('offer-accept')).toHaveCount(0);
    await ctx.close();
  });
});
