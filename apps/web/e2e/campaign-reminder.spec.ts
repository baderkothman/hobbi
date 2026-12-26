import { expect, test } from './fixtures';
import { addSession, browserFor, get, seedPublishedActivity, type Device } from './support/seed';

/**
 * C20: an activity reminder goes to the participants of one session (the contract's rule, Q-56). The
 * editor switches the audience to match the type, so the draft saves.
 */
test.describe('Campaign reminder', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(120_000);

  test('a reminder for one session saves as a draft', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const title = `Reminder ${Date.now()}`;
    const club = await seedPublishedActivity(title);
    const sessionId = await addSession(club.owner, club.activityId, 2 * 24 * 60);
    const ctx = await browserFor(browser, device, club.owner);
    const page = await ctx.newPage();
    await page.goto(`/en/club/${club.clubId}/campaigns/new`);
    await page.getByTestId('campaign-type').click();
    await page.getByRole('option', { name: 'Activity reminder' }).click();
    await expect(page.getByTestId('campaign-audience')).toContainText('Participants of a session');
    await page.getByTestId('campaign-activity').click();
    await page.getByRole('option', { name: title }).click();
    await page.getByTestId('campaign-session').click();
    await page.getByRole('option').last().click();
    await page.getByTestId('campaign-title').fill('See you tomorrow');
    await page.getByTestId('campaign-body').fill('Doors open at 18:00.');
    await page.getByTestId('campaign-save').click();
    await page.waitForURL(/\/campaigns\/[0-9a-f-]{36}$/);
    const id = page.url().split('/').pop()!;
    const saved = await get<{ type: string; audience: string; sessionId: string }>(club.owner.api, `/v1/campaigns/${id}`);
    expect(saved).toMatchObject({ type: 'activity_reminder', audience: 'session_participants' });
    expect([sessionId]).toContain(saved.sessionId);
    await ctx.close();
  });
});
