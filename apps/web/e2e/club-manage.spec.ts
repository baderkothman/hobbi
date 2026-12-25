import { expect, test } from './fixtures';
import { addSession, browserFor, get, newAccount, post, seedPublishedActivity, type Device } from './support/seed';
import { endSession } from './support/time-travel';

/**
 * Club management on the web (C02, C05, C21, C24, C25, C26) with a fresh verified club: profile edits
 * reach the API; the membership mode switches; the subscription is shown read-only; the owner
 * invites, re-permissions and revokes; and replies to a real review (booked, approved, session ended).
 */
test.describe('Club management', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(180_000);

  test('C05 profile, C26 settings, C25 subscription', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`CM Profile ${Date.now()}`);
    const visitor = await newAccount('explorer', 'CM Visitor');
    const ctx = await browserFor(browser, device, club.owner);
    const page = await ctx.newPage();

    await page.goto(`/en/club/${club.clubId}/profile`);
    await page.getByTestId('club-profile-description').fill('Bouldering for every level, every evening.');
    await page.getByTestId('club-profile-phone').fill('+36 30 123 4567');
    await page.getByTestId('club-profile-website').fill('https://example.com/climb');
    await page.getByTestId('club-profile-save').click();
    await expect(page.getByText('Profile saved')).toBeVisible();
    const pub = await get<{ description: string; contactPhone: string; website: string }>(visitor.api, `/v1/clubs/${club.clubId}`);
    expect(pub).toMatchObject({ description: 'Bouldering for every level, every evening.', contactPhone: '+36301234567', website: 'https://example.com/climb' });

    // An empty field clears it (null).
    await page.getByTestId('club-profile-website').fill('');
    await page.getByTestId('club-profile-save').click();
    await expect.poll(async () => (await get<{ website: string | null }>(visitor.api, `/v1/clubs/${club.clubId}`)).website).toBeNull();

    await page.goto(`/en/club/${club.clubId}/settings`);
    await page.getByTestId('club-mode-open').click();
    await expect(page.getByText('Settings saved')).toBeVisible();
    expect((await get<{ membershipMode: string }>(club.owner.api, `/v1/clubs/${club.clubId}/settings`)).membershipMode).toBe('open');
    // Joining is now immediate.
    expect((await post<{ status: string }>(visitor.api, `/v1/clubs/${club.clubId}/membership-requests`)).status).toBe('active');
    await page.getByTestId('club-mode-approval').click();
    await expect.poll(async () => (await get<{ membershipMode: string }>(club.owner.api, `/v1/clubs/${club.clubId}/settings`)).membershipMode).toBe('approval');

    await page.goto(`/en/club/${club.clubId}/subscription`);
    await expect(page.getByTestId('club-subscription')).toContainText('Active');
    await ctx.close();
  });

  test('C24 team: invite, revoke; C21 reply to a review', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`CM Team ${Date.now()}`);
    const ctx = await browserFor(browser, device, club.owner);
    const page = await ctx.newPage();

    await page.goto(`/en/club/${club.clubId}/team`);
    await expect(page.getByTestId('team-member')).toHaveCount(1);
    await expect(page.getByTestId('team-member')).toContainText('Owner');
    const email = `cm-manager-${Date.now()}@example.com`;
    await page.getByTestId('team-invite-email').fill(email);
    await page.getByTestId('team-invite-permissions').getByTestId('permission-bookings.manage').click();
    await page.getByTestId('team-invite-permissions').getByTestId('permission-messaging').click();
    await expect(page.getByTestId('team-invite-send')).toBeDisabled();
    await expect(page.getByText('Choose at least one permission.')).toBeVisible();
    await page.getByTestId('team-invite-permissions').getByTestId('permission-community.moderate').click();
    await page.getByTestId('team-invite-send').click();
    await expect(page.getByText('Invitation sent')).toBeVisible();
    const invitation = page.getByTestId('team-invitation').filter({ hasText: email });
    await expect(invitation.getByTestId('team-invitation-status')).toHaveText('Pending');
    await expect(invitation).toContainText('Community moderation');
    const listed = await get<{ data: { email: string; permissions: string[] }[] }>(club.owner.api, `/v1/clubs/${club.clubId}/manager-invitations`);
    expect(listed.data.find((i) => i.email === email)?.permissions).toEqual(['community.moderate']);
    await invitation.getByTestId('team-revoke').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke' }).click();
    await expect(invitation.getByTestId('team-invitation-status')).toHaveText('Revoked');

    // A real review: booked, approved, the session ended, then reviewed.
    const explorer = await newAccount('explorer', 'CM Reviewer');
    const sessionId = await addSession(club.owner, club.activityId, 30);
    const booking = await post<{ id: string }>(explorer.api, `/v1/sessions/${sessionId}/bookings`, {});
    await post(club.owner.api, `/v1/bookings/${booking.id}/approve`);
    await endSession(sessionId);
    await post(explorer.api, `/v1/bookings/${booking.id}/review`, { rating: 4, body: 'Good wall, crowded at 7.' });

    await page.goto(`/en/club/${club.clubId}/reviews`);
    await expect(page.getByTestId('club-reviews-summary')).toContainText('1 reviews');
    const review = page.getByTestId('club-review').filter({ hasText: 'Good wall, crowded at 7.' });
    await expect(review).toContainText('CM Reviewer');
    await review.getByTestId('club-review-reply-open').click();
    await review.getByTestId('club-review-reply-body').fill('Thanks! Try Tuesdays, they are quieter.');
    await review.getByTestId('club-review-reply-send').click();
    await expect(review.getByTestId('club-review-reply')).toContainText('Try Tuesdays');
    const reviews = await get<{ data: { reply: { body: string } | null }[] }>(explorer.api, `/v1/clubs/${club.clubId}/reviews`);
    expect(reviews.data[0]?.reply?.body).toBe('Thanks! Try Tuesdays, they are quieter.');
    await ctx.close();
  });
});
