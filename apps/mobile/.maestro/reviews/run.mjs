#!/usr/bin/env node
// Club reviews on E03 and E06, and a person's posts on E16 (native), against the isolated e2e API.
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/reviews/run.mjs --device <id> --app-id <bundle id>
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const opts = options('.maestro/reviews/run.mjs');
const { signIn, register, seedClub, endSession, maestro, inMinutes } = harness(opts, here);
const stamp = Date.now().toString(36);

const { owner, club, activity } = await seedClub({ title: `Reviews Native ${stamp}`, startsInMinutes: 26 * 60 });
const author = await signIn(await register('explorer', 'Native Reviewer'));
const past = await owner.post(`/v1/activities/${activity.id}/sessions`, { startsAt: inMinutes(30), endsAt: inMinutes(120), timezone: 'Europe/Budapest', capacity: 4 });
const booking = await author.post(`/v1/sessions/${past.id}/bookings`, {});
await owner.post(`/v1/bookings/${booking.id}/approve`);
await endSession(past.id);
const review = await author.post(`/v1/bookings/${booking.id}/review`, { rating: 4, body: 'Patient coaches.' });
await owner.put(`/v1/reviews/${review.id}/reply`, { body: 'Thank you!' });
await author.post('/v1/posts', { body: 'First climb done.', visibility: 'public' });
const authorId = (await author.get('/v1/me')).id;
const viewerEmail = await register('explorer', 'Native Viewer');

maestro('public-reviews.yaml', { EMAIL: viewerEmail, ACTIVITY_ID: activity.id, CLUB_ID: club.id, AUTHOR_ID: authorId });
console.log('\n✔ Public reviews passed on', opts.DEVICE);
