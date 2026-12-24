import { expect, test } from './fixtures';
import { addSession, browserFor, get, joinWaitlist, newAccount, post, seedPublishedActivity, type Device } from './support/seed';

/**
 * J4 (the club's booking decisions and session day) through the real UI: the club works in C10, C11
 * and C12; explorers act through the API, as their own screens are covered by J1 and J2. The API is
 * checked after each club action, so the test proves the effect, not only the screen.
 */
test.describe('J4: booking decisions and the session day', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(180_000);

  test('filter by session, reject (seat goes to the waitlist), approve, announce, remove from the waitlist, cancel', async ({
    browser,
    viewport,
    isMobile,
    hasTouch,
    userAgent,
    deviceScaleFactor,
  }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`Session day ${Date.now().toString(36)}`);
    const sessionId = await addSession(club.owner, club.activityId);
    const first = await newAccount('explorer', 'J4 First');
    const firstBooking = await post<{ id: string }>(first.api, `/v1/sessions/${sessionId}/bookings`, { note: 'Can I bring a friend next time?' });
    const waiter = await newAccount('explorer', 'J4 Waiter');
    const waiterEntry = await joinWaitlist(waiter, sessionId);

    const ctx = await browserFor(browser, device, club.owner);
    const page = await ctx.newPage();

    // --- C11 → C10 filtered to the session, with its seats -----------------------------------------
    await page.goto(`/en/club/${club.clubId}/sessions/${sessionId}`);
    await page.getByTestId('roster-requests').click();
    await page.waitForURL(/\/bookings\?status=all&session=/);
    await expect(page.getByTestId('session-filter')).toContainText('1 of 1 seats held · 0 free');
    const firstRow = page.getByTestId('booking-request').filter({ hasText: 'J4 First' });
    await expect(firstRow).toContainText('Can I bring a friend next time?');
    await expect(page.getByTestId('booking-request')).toHaveCount(1); // only this session

    // --- Reject: the freed seat is offered to the waitlist automatically (BR-WL-3) ------------------
    await firstRow.getByRole('button', { name: 'Reject' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Reject' }).click();
    await expect(firstRow.getByText('Rejected')).toBeVisible();
    expect((await get<{ status: string }>(first.api, `/v1/bookings/${firstBooking.id}`)).status).toBe('rejected');

    await page.goto(`/en/club/${club.clubId}/sessions/${sessionId}/waitlist?status=offered`);
    await expect(page.getByTestId('waitlist-person').filter({ hasText: 'J4 Waiter' })).toContainText('Offer open until');

    // --- The waiter accepts (API); the club approves in C10 ---------------------------------------------
    const accepted = await post<{ id: string }>(waiter.api, `/v1/waitlist-entries/${waiterEntry}/accept`);
    await page.goto(`/en/club/${club.clubId}/bookings?status=pending&session=${sessionId}`);
    await page.getByTestId('booking-request').filter({ hasText: 'J4 Waiter' }).getByTestId('booking-approve').click();
    await expect(page.getByTestId('booking-request').filter({ hasText: 'J4 Waiter' })).toHaveCount(0);

    // --- C11: announcement to approved participants (BR-ATT-3) ----------------------------------------
    await page.goto(`/en/club/${club.clubId}/sessions/${sessionId}`);
    await expect(page.getByTestId('participant').filter({ hasText: 'J4 Waiter' })).toBeVisible();
    await page.locator('#announce-message').fill('Bring warm clothes: we climb outside today.');
    await page.getByTestId('announce-send').click();
    await expect(page.getByText('Announcement sent')).toBeVisible();
    await expect
      .poll(async () => (await get<{ data: { type: string; body: string }[] }>(waiter.api, '/v1/notifications')).data.some((n) => n.type === 'announcement' && n.body.includes('warm clothes')))
      .toBe(true);

    // --- C12: remove someone from the waitlist ----------------------------------------------------------
    const late = await newAccount('explorer', 'J4 Late');
    const lateEntry = await joinWaitlist(late, sessionId);
    await page.getByTestId('roster-waitlist').click();
    await page.waitForURL(/\/waitlist$/);
    const lateRow = page.getByTestId('waitlist-person').filter({ hasText: 'J4 Late' });
    await expect(lateRow).toContainText('Number 1 in line');
    await expect(lateRow.getByTestId('waitlist-offer')).toHaveCount(0); // no free seat to offer
    await lateRow.getByTestId('waitlist-remove').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByTestId('waitlist-person').filter({ hasText: 'J4 Late' })).toHaveCount(0);
    const lateEntries = await get<{ data: { id: string; status: string }[] }>(late.api, `/v1/me/waitlist-entries?sessionId=${sessionId}`);
    expect(lateEntries.data.find((e) => e.id === lateEntry)?.status).toBe('removed');

    // --- C10: club-side cancel needs a reason, which reaches the explorer (BR-BKG-7) ----------------------
    await page.goto(`/en/club/${club.clubId}/bookings?status=approved&session=${sessionId}`);
    const approvedRow = page.getByTestId('booking-request').filter({ hasText: 'J4 Waiter' });
    await approvedRow.getByTestId('booking-cancel').click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByRole('button', { name: 'Cancel booking' })).toBeDisabled(); // a reason is required
    await dialog.getByLabel('Reason (shown to the explorer)').fill('The instructor is ill.');
    await dialog.getByRole('button', { name: 'Cancel booking' }).click();
    await expect(page.getByText('Booking cancelled. J4 Waiter has been notified.')).toBeVisible();
    const cancelled = await get<{ status: string; reason: string | null }>(waiter.api, `/v1/bookings/${accepted.id}`);
    expect(cancelled).toMatchObject({ status: 'cancelled', reason: 'The instructor is ill.' });

    await ctx.close();
  });
});
