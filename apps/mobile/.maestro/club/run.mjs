#!/usr/bin/env node
// Club management on native (C05, C13, C15, C17, C19–C22, C24–C26), against the isolated e2e API.
// The script seeds a verified club with a follower, a member post, a participant and a review.
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/club/run.mjs --device <id> --app-id <bundle id>
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const opts = options('.maestro/club/run.mjs');
const { signIn, register, seedClub, endSession, maestro, inMinutes } = harness(opts, here);
const stamp = Date.now().toString(36);
const fail = (message) => {
  console.error(`✖ ${message}`);
  process.exit(1);
};

const { owner, ownerEmail, club, activity, session } = await seedClub({ title: `Native Club ${stamp}`, startsInMinutes: 3 * 24 * 60 });
// A participant of the upcoming session (for C13 and C22), and a past session with a review (C21).
const participant = await signIn(await register('explorer', 'Club Native Participant'));
const booking = await participant.post(`/v1/sessions/${session.id}/bookings`, {});
await owner.post(`/v1/bookings/${booking.id}/approve`);
const past = await owner.post(`/v1/activities/${activity.id}/sessions`, { startsAt: inMinutes(30), endsAt: inMinutes(120), timezone: 'Europe/Budapest', capacity: 4 });
const pastBooking = await participant.post(`/v1/sessions/${past.id}/bookings`, {});
await owner.post(`/v1/bookings/${pastBooking.id}/approve`);
await endSession(past.id);
await participant.post(`/v1/bookings/${pastBooking.id}/review`, { rating: 5, body: 'Great evening.' });
await participant.put(`/v1/clubs/${club.id}/follow`);
const membership = await participant.post(`/v1/clubs/${club.id}/membership-requests`);
if (membership.status === 'pending') await owner.post(`/v1/membership-requests/${membership.id}/approve`);
const memberPost = await participant.post('/v1/posts', { body: 'Who is in for Sunday?', visibility: 'public', communityClubId: club.id });

const inviteEmail = `native-manager-${stamp}@example.com`;
maestro('club-manage.yaml', { EMAIL: ownerEmail, INVITE_EMAIL: inviteEmail });
const c = await owner.get(`/v1/clubs/${club.id}`);
if (c.description !== 'Bouldering every evening.') fail(`description not saved: ${c.description}`);
if ((await owner.get(`/v1/clubs/${club.id}/settings`)).membershipMode !== 'open') fail('membership mode not saved');
if (!(await owner.get(`/v1/clubs/${club.id}/manager-invitations`)).data.some((i) => i.email === inviteEmail && i.status === 'pending')) fail('invitation missing');
if ((await owner.get(`/v1/clubs/${club.id}/reviews`)).data[0]?.reply?.body !== 'Thanks for coming!') fail('reply missing');

maestro('club-grow.yaml', { EMAIL: ownerEmail });
if (!(await owner.get(`/v1/posts/${memberPost.id}`)).pinned) fail('post not pinned');
const threads = await Promise.all((await participant.get('/v1/conversations')).data.map((t) => participant.get(`/v1/conversations/${t.id}/messages`)));
if (!JSON.stringify(threads).includes('Bring your own chalk.')) fail('broadcast missing');
const campaigns = (await owner.get(`/v1/clubs/${club.id}/campaigns`)).data;
if (!campaigns.some((x) => x.title === 'Open day' && ['sending', 'sent'].includes(x.status))) fail(`campaign not sent: ${JSON.stringify(campaigns.map((x) => x.status))}`);

console.log('\n✔ Club management passed on', opts.DEVICE);
