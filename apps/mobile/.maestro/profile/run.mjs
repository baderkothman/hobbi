#!/usr/bin/env node
// The explorer's own screens on native (E22, E23, A06, E21, E15, E17, E05, E14, A04), against the
// isolated e2e API (started with scripts/e2e-api.mjs, whose mail outbox the A04 check reads).
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/profile/run.mjs --device <id> --app-id <bundle id>
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const opts = options('.maestro/profile/run.mjs');
const { signIn, register, seedClub, endSession, maestro, inMinutes } = harness(opts, here);
const stamp = Date.now().toString(36);
const fail = (message) => {
  console.error(`✖ ${message}`);
  process.exit(1);
};

// ---- E22, E23, A06, E21 ---------------------------------------------------------------------------
const name = `Profile Native ${stamp}`;
const email = await register('explorer', name);
const me = await signIn(email);
const { owner, club, activity } = await seedClub({ title: `Profile Club ${stamp}`, startsInMinutes: 26 * 60 });
const session = await owner.post(`/v1/activities/${activity.id}/sessions`, { startsAt: inMinutes(30), endsAt: inMinutes(120), timezone: 'Europe/Budapest', capacity: 4 });
const booking = await me.post(`/v1/sessions/${session.id}/bookings`, {});
await owner.post(`/v1/bookings/${booking.id}/approve`);
await endSession(session.id);
const review = await me.post(`/v1/bookings/${booking.id}/review`, { rating: 4, body: 'Lovely evening.' });
await owner.put(`/v1/reviews/${review.id}/reply`, { body: 'Thanks for coming!' });
const newName = `Renamed ${stamp}`;
maestro('explorer-profile.yaml', { EMAIL: email, NAME: name, NEW_NAME: newName });
const after = await me.get('/v1/me');
if (after.displayName !== newName || after.bio !== 'Weekend climber.' || after.city !== 'Budapest') fail(`profile not saved: ${JSON.stringify({ n: after.displayName, b: after.bio, c: after.city })}`);
if (!after.interests.some((c) => c.slug === 'music')) fail('interest not saved');

// ---- E05, E15, E17 --------------------------------------------------------------------------------
const friendName = `Friend ${stamp}`;
const friendEmail = await register('explorer', friendName);
const friend = await signIn(friendEmail);
const [myId, friendId] = [(await me.get('/v1/me')).id, (await friend.get('/v1/me')).id];
await me.put(`/v1/users/${friendId}/follow`);
await friend.put(`/v1/users/${myId}/follow`);
await me.put(`/v1/clubs/${club.id}/follow`);
maestro('explorer-social.yaml', { EMAIL: email, NAME: newName, FRIEND: friendName, CLUB_NAME: club.name, MY_ID: myId });

// ---- E14 ------------------------------------------------------------------------------------------
maestro('explorer-story.yaml', { EMAIL: email });
const stories = (await me.get('/v1/stories')).data;
if (stories.some((s) => s.caption === 'Morning at the crag')) fail('the story was not deleted');

// ---- A04 ------------------------------------------------------------------------------------------
const outbox = resolve(here, '../../../../.e2e/outbox.jsonl');
const before = existsSync(outbox) ? readFileSync(outbox, 'utf8').split('\n').filter(Boolean).length : 0;
maestro('forgot-password.yaml', { EMAIL: email });
await new Promise((r) => setTimeout(r, 2000));
const lines = existsSync(outbox) ? readFileSync(outbox, 'utf8').split('\n').filter(Boolean) : [];
if (!lines.slice(before).some((l) => JSON.parse(l).kind === 'password-reset')) fail('no reset link was sent');

console.log('\n✔ Profile and social passed on', opts.DEVICE);
