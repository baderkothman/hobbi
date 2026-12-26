import { expect, test } from './fixtures';
import { addSession, browserFor, get, newAccount, post, seedPublishedActivity, type Device } from './support/seed';

/** C06 edit a location, C09 edit a session and a weekly series, C03 the 30-day overview. */
test.describe('Club schedule and places', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(150_000);

  test('edit location, session and series; dashboard overview', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`Partials ${Date.now()}`);
    const sessionId = await addSession(club.owner, club.activityId, 3 * 24 * 60);
    const explorer = await newAccount('explorer', 'Partials Booker');
    await post(explorer.api, `/v1/sessions/${sessionId}/bookings`, {});
    const series = await post<{ id: string }>(club.owner.api, `/v1/activities/${club.activityId}/series`, {
      frequency: 'weekly', byWeekday: [2], startsOn: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10), localStartTime: '18:30', durationMinutes: 90, timezone: 'Europe/Budapest', capacity: 6,
    });
    const ctx = await browserFor(browser, device, club.owner);
    const page = await ctx.newPage();

    // C03
    await page.goto(`/en/club/${club.clubId}`);
    await expect(page.getByTestId('club-overview')).toBeVisible();
    await expect(page.getByTestId('overview-requested')).toContainText(/[1-9]/);

    // C06
    await page.goto(`/en/club/${club.clubId}/locations`);
    await page.getByTestId('location').first().getByTestId('location-edit').click();
    await page.locator('#loc-name').fill('North wall');
    await page.getByTestId('location-save').click();
    await expect(page.getByTestId('location').filter({ hasText: 'North wall' })).toBeVisible();
    const locs = await get<{ data: { name: string }[] }>(club.owner.api, `/v1/clubs/${club.clubId}/locations`);
    expect(locs.data.map((l) => l.name)).toContain('North wall');

    // C09: the booked session gets more seats; capacity can't go below the one held.
    await page.goto(`/en/club/${club.clubId}/activities/${club.activityId}/schedule`);
    const row = page.getByTestId('club-session').filter({ hasText: '1 of' }).first();
    await row.getByTestId('session-edit').click();
    await page.getByTestId('session-edit-capacity').fill('9');
    await page.getByTestId('session-edit-save').click();
    await expect(page.getByText('Session updated')).toBeVisible();
    const sessions = await get<{ data: { id: string; capacity: number }[] }>(club.owner.api, `/v1/activities/${club.activityId}/sessions?limit=100`);
    expect(sessions.data.find((x) => x.id === sessionId)?.capacity).toBe(9);

    // C09: the weekly series moves from Tuesday to Tuesday and Thursday.
    await page.getByTestId('series-edit').first().click();
    await page.getByTestId('series-edit-day-TH').click();
    await page.getByTestId('series-edit-save').click();
    await expect(page.getByText('Series updated')).toBeVisible();
    const list = await get<{ data: { id: string; byWeekday: number[] }[] }>(club.owner.api, `/v1/activities/${club.activityId}/series`);
    expect(list.data.find((x) => x.id === series.id)?.byWeekday).toEqual([2, 4]);
    await ctx.close();
  });
});
