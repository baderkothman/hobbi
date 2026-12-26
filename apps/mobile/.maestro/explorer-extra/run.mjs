#!/usr/bin/env node
// E08 (announcement, calendar file) and E13 (two images in a post) on native, against the e2e API.
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/explorer-extra/run.mjs --device <id> --app-id <bundle id>
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const opts = options('.maestro/explorer-extra/run.mjs');
const { signIn, register, seedClub, maestro } = harness(opts, here);
const { owner, session } = await seedClub({ title: `Explorer extra ${Date.now().toString(36)}`, startsInMinutes: 2 * 24 * 60 });
const email = await register('explorer', 'Native Extras');
const explorer = await signIn(email);
const booking = await explorer.post(`/v1/sessions/${session.id}/bookings`, {});
await owner.post(`/v1/bookings/${booking.id}/approve`);
await owner.post(`/v1/sessions/${session.id}/announcements`, { message: 'Bring warm clothes.' });

maestro('booking-posts.yaml', { EMAIL: email, BOOKING_ID: booking.id });
const me = await explorer.get('/v1/me');
const posts = (await explorer.get(`/v1/users/${me.id}/posts`)).data;
const post = posts.find((p) => p.body === 'Two views from the top.');
if (!post || post.media.length !== 2) {
  console.error(`✖ expected a post with two images, got ${JSON.stringify(post?.media?.length)}`);
  process.exit(1);
}
console.log('\n✔ Explorer extras passed on', opts.DEVICE);
