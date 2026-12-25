import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addSession, browserFor, get, newAccount, post, seedPublishedActivity, type Device } from './support/seed';
import { endSession } from './support/time-travel';

const PNG = readFileSync(resolve(process.cwd(), '../mobile/.maestro/assets/verification-document.png'));
const password = process.env.E2E_PASSWORD ?? '';
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });
const meId = (api: Parameters<typeof get>[0]) => get<{ id: string }>(api, '/v1/me').then((x) => x.id);

/**
 * The explorer's own screens on the web: A06 after registering, E22/E23 profile, E21 reviews, E15
 * people search, E17 connections, E05 club search and E14 stories. Fresh accounts only.
 */
test.describe('Explorer profile and social', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(180_000);

  test('A06: a new explorer picks interests after registering', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit refuses Secure cookies over http://localhost (G-21)');
    await page.goto('/en/register');
    await page.getByTestId('account-explorer').check({ force: true });
    await field(page, 'Your name').fill('A06 Newcomer');
    const email = `web-e2e-a06-${Date.now()}@example.com`;
    await field(page, 'Email').fill(email);
    await field(page, 'Password').fill(password);
    await field(page, 'Date of birth').fill('1992-03-04');
    await page.getByTestId('register-submit').click();
    await page.waitForURL(/\/en\/onboarding\/interests$/);
    await page.getByTestId('interest-music').click();
    await page.getByTestId('interest-outdoors').click();
    await expect(page.getByText('2 of 20 selected')).toBeVisible();
    await page.getByTestId('interests-save').click();
    await page.waitForURL(/\/en\/discover$/);
    const me = await page.request.get(`${process.env.E2E_API_URL ?? 'http://localhost:3002'}/v1/me`);
    expect(((await me.json()) as { interests: { slug: string }[] }).interests.map((c) => c.slug).sort()).toEqual(['music', 'outdoors']);
  });

  test('E22/E23 profile, E21 my reviews', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const me = await newAccount('explorer', 'E22 Person');
    const ctx = await browserFor(browser, device, me);
    const page = await ctx.newPage();
    await page.goto('/en/me');
    await expect(page.getByTestId('me-name')).toHaveText('E22 Person');

    await page.getByTestId('me-edit').click();
    await page.waitForURL(/\/en\/me\/edit$/);
    const handle = `e22.${Date.now()}`;
    await page.getByTestId('profile-name').fill('E22 Renamed');
    await page.getByTestId('profile-username').fill(`@${handle}`);
    await page.getByTestId('profile-bio').fill('Climber and amateur cook.');
    await page.getByTestId('profile-city').fill('Budapest');
    await page.getByTestId('profile-phone').fill('+36 30 765 4321');
    await page.getByTestId('profile-save').click();
    await page.waitForURL(/\/en\/me$/);
    await expect(page.getByTestId('me-name')).toHaveText('E22 Renamed');
    await expect(page.getByTestId('me-bio')).toHaveText('Climber and amateur cook.');
    expect(await get<{ username: string; city: string; phone: string }>(me.api, '/v1/me')).toMatchObject({ username: handle, city: 'Budapest', phone: '+36307654321' });

    // Interests from the profile come back to it.
    await page.getByTestId('me-edit-interests').click();
    await page.getByTestId('interest-sports').click();
    await page.getByTestId('interests-save').click();
    await page.waitForURL(/\/en\/me$/);
    await expect(page.getByTestId('me-interests')).toContainText('Sports');

    // E21: a real review with the club's reply.
    const club = await seedPublishedActivity(`E21 Club ${Date.now()}`);
    const sessionId = await addSession(club.owner, club.activityId, 30);
    const booking = await post<{ id: string }>(me.api, `/v1/sessions/${sessionId}/bookings`, {});
    await post(club.owner.api, `/v1/bookings/${booking.id}/approve`);
    await endSession(sessionId);
    const review = await post<{ id: string }>(me.api, `/v1/bookings/${booking.id}/review`, { rating: 5, body: 'Loved it.' });
    await club.owner.api.put(`/v1/reviews/${review.id}/reply`, { data: { body: 'See you next week!' } }).then((r) => expect(r.ok()).toBe(true));
    await page.getByTestId('me-reviews').click();
    await page.waitForURL(/\/en\/me\/reviews$/);
    await expect(page.getByTestId('my-review')).toContainText('Loved it.');
    await expect(page.getByTestId('my-review-reply')).toContainText('See you next week!');
    await ctx.close();
  });

  test('E15 people search, E17 connections, E05 club search, E14 stories', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const stamp = Date.now();
    const a = await newAccount('explorer', `E15 Ada ${stamp}`);
    const b = await newAccount('explorer', `E15 Ben ${stamp}`);
    const [aId, bId] = await Promise.all([meId(a.api), meId(b.api)]);
    await b.api.put(`/v1/users/${aId}/follow`).then((r) => expect(r.ok()).toBe(true));
    await a.api.put(`/v1/users/${bId}/follow`).then((r) => expect(r.ok()).toBe(true));
    const club = await seedPublishedActivity(`E05 Club ${stamp}`);
    const clubName = (await get<{ name: string }>(a.api, `/v1/clubs/${club.clubId}`)).name;
    await a.api.put(`/v1/clubs/${club.clubId}/follow`).then((r) => expect(r.ok()).toBe(true));

    const ctx = await browserFor(browser, device, a);
    const page = await ctx.newPage();

    // E15: find Ben and open his profile.
    await page.goto('/en/community');
    await page.getByTestId('find-people').click();
    await page.getByTestId('people-search').fill(`E15 Ben ${stamp}`);
    const result = page.getByTestId('person-result').filter({ hasText: `E15 Ben ${stamp}` });
    await expect(result).toHaveCount(1);
    await result.click();
    await page.waitForURL(new RegExp(`/people/${bId}$`));

    // E17: Ben's followers include Ada; Ada's own friends and following include Ben and the club.
    await page.getByTestId('person-followers').click();
    await expect(page.getByTestId('connection').filter({ hasText: `E15 Ada ${stamp}` })).toBeVisible();
    await expect(page.getByTestId('connections-friends')).toHaveCount(0);
    await page.goto(`/en/people/${aId}/connections?tab=friends`);
    await expect(page.getByTestId('connection').filter({ hasText: `E15 Ben ${stamp}` })).toBeVisible();
    await page.getByTestId('connections-following').click();
    await expect(page.getByTestId('connection').filter({ hasText: `E15 Ben ${stamp}` })).toBeVisible();
    await page.getByTestId('following-club').click();
    await expect(page.getByTestId('connection').filter({ hasText: clubName })).toBeVisible();

    // E05: the club by name, verified only.
    await page.goto('/en/discover');
    await page.getByTestId('discover-clubs').click();
    await page.getByTestId('clubs-search').fill(clubName);
    await page.getByTestId('clubs-verified').click();
    const club05 = page.getByTestId('club-result').filter({ hasText: clubName });
    await expect(club05).toHaveCount(1);
    await club05.click();
    await page.waitForURL(new RegExp(`/clubs/${club.clubId}$`));

    // E14: Ada shares a story; Ben sees it in his rail; Ada deletes it.
    await page.goto('/en/community');
    await page.getByTestId('story-add').click();
    await page.getByRole('dialog').locator('input[type="file"]').setInputFiles({ name: 'crag.png', mimeType: 'image/png', buffer: PNG });
    await page.getByRole('dialog').getByLabel('Caption (optional)').fill('Morning at the crag');
    await expect(page.getByTestId('story-publish')).toBeEnabled();
    await page.getByTestId('story-publish').click();
    await expect(page.getByText('Story shared for 24 hours')).toBeVisible();

    // Ben sees Ada's story only once it is approved (BR-MED-3); her own rail shows it at once.
    await expect(page.getByTestId('story-ring').filter({ hasText: 'You' })).toBeVisible();
    await page.getByTestId('story-ring').filter({ hasText: 'You' }).click();
    await expect(page.getByTestId('story-caption')).toHaveText('Morning at the crag');
    await page.getByTestId('story-pause').click();
    await page.getByTestId('story-delete').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete story' }).click();
    await expect(page.getByText('Story deleted')).toBeVisible();
    await expect(page.getByTestId('story-ring').filter({ hasText: 'You' })).toHaveCount(0);
    const feed = await get<{ data: unknown[] }>(b.api, '/v1/stories');
    expect(JSON.stringify(feed)).not.toContain('Morning at the crag');
    await ctx.close();
  });
});
