import { expect, test } from './fixtures';
import { browserFor, get, newAccount, seedPublishedActivity, type Device } from './support/seed';

/**
 * P01–P03: the public pages are server-rendered with anonymous data (FD-02). The HTML itself, before
 * any script runs, carries the content and the sharing metadata; in a browser the page hydrates
 * without errors (the fixture fails on any console error), and a signed-in account leaves P01 for
 * its own home.
 */
test.describe('Server-rendered public pages', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(120_000);

  test('P01, P02, P03 HTML carries content and metadata; pages hydrate cleanly', async ({ page, request }) => {
    const club = await seedPublishedActivity(`P02 Public ${Date.now()}`);
    const visitor = await newAccount('explorer', 'P Visitor');
    const activity = await get<{ title: string; club: { name: string } }>(visitor.api, `/v1/activities/${club.activityId}`);
    const clubView = await get<{ name: string }>(visitor.api, `/v1/clubs/${club.clubId}`);

    // P01: categories and upcoming activities in the HTML.
    const home = await (await request.get('/en')).text();
    expect(home).toContain('Hobbies near you, run by verified clubs');
    expect(home).toContain('data-testid="home-categories"');
    expect(home).toContain('Sports');
    expect(home).toMatch(/<link rel="canonical" href="[^"]*\/en"/);

    // P02: the activity's title in the document title, the description meta and Open Graph, and the body.
    const p02 = await (await request.get(`/en/activities/${club.activityId}`)).text();
    expect(p02).toContain(`<title>${activity.title}`);
    expect(p02).toContain(`<meta property="og:title" content="${activity.title}"`);
    expect(p02).toMatch(new RegExp(`<link rel="alternate" hreflang="ar" href="[^"]*/ar/activities/${club.activityId}"`, 'i'));
    expect(p02).toContain(`>${activity.title}<`);

    // P03: the club.
    const p03 = await (await request.get(`/en/clubs/${club.clubId}`)).text();
    expect(p03).toContain(`<title>${clubView.name}`);
    expect(p03).toContain(`<meta property="og:title" content="${clubView.name}"`);
    expect(p03).toContain(`>${clubView.name}<`);

    // In the browser: hydration without console errors, and the client takes over (sessions load).
    await page.goto(`/en/activities/${club.activityId}`);
    await expect(page.getByRole('heading', { name: activity.title })).toBeVisible();
    await page.goto(`/en/clubs/${club.clubId}`);
    await expect(page.getByRole('heading', { name: clubView.name })).toBeVisible();
    await page.goto('/en');
    await expect(page.getByTestId('home-activities')).toBeVisible();
    await page.getByTestId('home-browse').click();
    await page.waitForURL(/\/en\/discover$/);
  });

  test('a signed-in explorer leaves P01 for Discover', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const me = await newAccount('explorer', 'P Member');
    const ctx = await browserFor(browser, device, me);
    const page = await ctx.newPage();
    await page.goto('/en');
    await page.waitForURL(/\/en\/discover/);
    await ctx.close();
  });
});
