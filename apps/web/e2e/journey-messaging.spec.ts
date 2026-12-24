import { expect, test } from './fixtures';
import { browserFor, get, newAccount, seedPublishedActivity, type Device } from './support/seed';

/**
 * J5b (messaging) with two live browsers: an explorer messages a club from its profile; the club
 * reads it in C18 and the explorer sees "Seen" without reloading; the club's reply arrives in the
 * explorer's thread over realtime. Club messages never name the staff member who sent them. Then an
 * explorer messages another explorer from their profile (E16).
 */
test.describe('J5b: messaging', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(180_000);

  test('explorer ↔ club in real time with read receipts, sent as the club; explorer ↔ explorer', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const club = await seedPublishedActivity(`Messaging ${Date.now().toString(36)}`);
    const explorer = await newAccount('explorer', 'J5 Writer');

    const exCtx = await browserFor(browser, device, explorer);
    const ex = await exCtx.newPage();
    await ex.goto(`/en/clubs/${club.clubId}`);
    await ex.getByTestId('club-message').click();
    await ex.waitForURL(/\/en\/messages\/[0-9a-f-]{36}$/);
    const conversationId = ex.url().split('/').pop()!;
    await expect(ex.getByRole('heading', { name: `Club ${club.title}` })).toBeVisible();
    await ex.getByLabel('Write a message').fill('Hello, is there parking nearby?');
    await ex.getByTestId('message-send').click();
    await expect(ex.getByTestId('message-mine').filter({ hasText: 'Hello, is there parking nearby?' })).toBeVisible();
    await expect(ex.getByTestId('message-seen')).toHaveCount(0);

    // --- C18: the club opens its inbox and the thread ----------------------------------------------------
    const clubCtx = await browserFor(browser, device, club.owner);
    const cl = await clubCtx.newPage();
    await cl.goto(`/en/club/${club.clubId}/messages`);
    const row = cl.getByTestId('conversation').filter({ hasText: 'J5 Writer' });
    await expect(row.getByTestId('conversation-unread')).toHaveText('1');
    await row.click();
    await expect(cl.getByTestId('message-theirs').filter({ hasText: 'Hello, is there parking nearby?' })).toBeVisible();

    // Read receipt reaches the explorer live (conversation.read), no reload.
    await expect(ex.getByTestId('message-seen')).toBeVisible({ timeout: 15_000 });

    // --- The club replies; it arrives live, as the club ------------------------------------------------
    await cl.getByLabel('Write a message').fill('Yes, free parking behind the studio.');
    await cl.getByTestId('message-send').click();
    await expect(cl.getByTestId('message-mine').filter({ hasText: 'Yes, free parking' })).toBeVisible();
    await expect(ex.getByTestId('message-theirs').filter({ hasText: 'Yes, free parking behind the studio.' })).toBeVisible({ timeout: 15_000 });
    // The staff member's name appears nowhere on either side (BR-MSG-2).
    await expect(ex.getByText(club.owner.name)).toHaveCount(0);
    await expect(cl.getByText(club.owner.name)).toHaveCount(0);
    const thread = await get<{ data: { body: string; sender: { type: string; userId: string | null; clubId: string | null } }[] }>(explorer.api, `/v1/conversations/${conversationId}/messages`);
    const reply = thread.data.find((m) => m.body.startsWith('Yes, free parking'));
    expect(reply?.sender).toEqual({ type: 'club', userId: null, clubId: club.clubId });

    // --- E16: explorer to explorer ----------------------------------------------------------------------
    const friend = await newAccount('explorer', 'J5 Friend');
    const friendId = (await get<{ id: string }>(friend.api, '/v1/me')).id;
    await ex.goto(`/en/people/${friendId}`);
    await ex.getByTestId('person-follow').click();
    await expect(ex.getByTestId('person-unfollow')).toBeVisible();
    await ex.getByTestId('person-message').click();
    await ex.waitForURL(/\/en\/messages\/[0-9a-f-]{36}$/);
    await ex.getByLabel('Write a message').fill('Want to join Thursday’s session?');
    await ex.getByTestId('message-send').click();
    await expect(ex.getByTestId('message-mine').filter({ hasText: 'Thursday' })).toBeVisible();
    const friendInbox = await get<{ data: { unreadCount: number; counterpart: { person: { displayName: string } | null } }[] }>(friend.api, '/v1/conversations');
    expect(friendInbox.data.find((c) => c.counterpart.person?.displayName === 'J5 Writer')?.unreadCount).toBe(1);

    await Promise.all([exCtx.close(), clubCtx.close()]);
  });
});
