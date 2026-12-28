import { expect, test } from './fixtures';
import { BEIRUT, get, newAccount, seedPublishedActivity, type Device } from './support/seed';

/**
 * E02 "Near me" and E23 profile location with the browser's geolocation (G-17 interim): near the seeded
 * venue (Budapest) the activity is found, far away it is not; the profile stores a rounded point.
 */
test.describe('Location', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(120_000);

  test('E02 near me and E23 location', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const title = `Near ${Date.now()}`;
    await seedPublishedActivity(title);
    const me = await newAccount('explorer', 'Near Explorer');
    // Wide screens show the filter rail; narrow ones open the Filters sheet first (UI-UX plan P1.3).
    const nearMe = async (page: import('@playwright/test').Page) => {
      const sheet = page.getByTestId('discover-filters');
      if (await sheet.isVisible()) await sheet.click();
      await page.getByRole('button', { name: 'Near me' }).click();
      const done = page.getByTestId('discover-show-results');
      if (await done.isVisible()) await done.click();
    };
    const open = async (lat: number, lng: number) =>
      browser.newContext({ ...device, storageState: await me.api.storageState(), locale: 'en-US', geolocation: { latitude: lat, longitude: lng }, permissions: ['geolocation'] });

    // Near the venue (Budapest): found.
    let ctx = await open(47.4979, 19.0402);
    let page = await ctx.newPage();
    await page.goto(`/en/discover?q=${encodeURIComponent(title)}`);
    await nearMe(page);
    await page.waitForURL(/near=47\.50%2C19\.04|near=47\.50,19\.04/);
    await expect(page.getByTestId('activity-card').filter({ hasText: title })).toBeVisible();

    // E23: the profile stores the point, rounded to ~100 m.
    await page.goto('/en/me/edit');
    await page.getByTestId('profile-location-use').click();
    await expect(page.getByTestId('profile-location')).toContainText('Set to your approximate location');
    expect((await get<{ location: { lat: number; lng: number } | null }>(me.api, '/v1/me')).location).toEqual({ lat: 47.498, lng: 19.04 });
    await page.getByTestId('profile-location-clear').click();
    await expect(page.getByTestId('profile-location')).toContainText('Not set.');
    await ctx.close();

    // Far away: not found.
    ctx = await open(10, 10);
    page = await ctx.newPage();
    await page.goto(`/en/discover?q=${encodeURIComponent(title)}`);
    await nearMe(page);
    await page.waitForURL(/near=10/);
    await expect(page.getByText('No activities match')).toBeVisible();
    await ctx.close();
  });

  test('E02 location refused: choose an area instead (UI-UX plan P1.2, P1.3)', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const title = `Area ${Date.now()}`;
    await seedPublishedActivity(title, BEIRUT);
    const me = await newAccount('explorer', 'Area Explorer');
    // No geolocation permission: the browser refuses the position.
    const ctx = await browser.newContext({ ...device, storageState: await me.api.storageState(), locale: 'en-US', permissions: [] });
    const page = await ctx.newPage();
    await page.goto(`/en/discover?q=${encodeURIComponent(title)}`);
    const sheet = page.getByTestId('discover-filters');
    if (await sheet.isVisible()) await sheet.click();
    await page.getByRole('button', { name: 'Near me' }).click();
    const done = page.getByTestId('discover-show-results');
    if (await done.isVisible()) await done.click();

    const fallback = page.getByTestId('location-off');
    await expect(fallback).toContainText('You can still search near a place you choose.');
    await fallback.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Beirut' }).click();
    await page.waitForURL(/area=beirut/);
    await expect(page.getByTestId('activity-card').filter({ hasText: title })).toBeVisible();

    // Every applied filter is a removable chip.
    const applied = page.getByTestId('applied-filters');
    await expect(applied).toContainText('Near Beirut');
    await applied.getByRole('button', { name: 'Remove filter: Near Beirut' }).click();
    await expect(page).not.toHaveURL(/area=/);
    await ctx.close();
  });
});
