#!/usr/bin/env node
// J5 (community and messaging) on native, against the isolated e2e API. The club side is seeded
// through the API (approval-mode community and a public post as the club); explorers act in the app.
//   1. E03 → E06: follow and request to join; the club approves in C14 (app);
//   2. E11: like the club's post (optimistic), comment (E12); post in the community with a photo
//      (E13) that shows "in review"; the API shows staff can't see the image;
//   3. E06 → E19: message the club and keep the thread open while the harness reads and replies as
//      the club through the API; the reply and "Seen" must arrive live;
//   4. C18: the club replies from its inbox in the app; the API shows it was sent as the club.
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/j5/run.mjs --device <id> --app-id <bundle id>
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const opts = options('.maestro/j5/run.mjs');
const { signIn, register, seedClub, maestro } = harness(opts, here);
const title = `Native community ${Date.now().toString(36)}`;
const { owner, ownerEmail, club } = await seedClub({ title, ownerName: 'J5 Native Staff', price: { amountMinor: 0, currency: 'EUR' }, capacity: 6, startsInMinutes: 26 * 60 });
await owner.patch(`/v1/clubs/${club.id}/settings`, { membershipMode: "approval" });
const clubPost = await owner.post('/v1/posts', { body: 'Welcome to our wall!', visibility: 'public', actingClubId: club.id, mediaIds: [] });
const email = await register('explorer', 'J5 Native Member');
const explorer = await signIn(email);

// ---- 1 ----------------------------------------------------------------------------------------------
maestro('explorer-follow-join.yaml', { EMAIL: email, TITLE: title });
maestro('club-approve-member.yaml', { EMAIL: ownerEmail, NAME: 'J5 Native Member' });
const relation = (await explorer.get(`/v1/clubs/${club.id}`)).explorer;
if (!relation?.following || relation.membership?.status !== 'active') throw new Error(`expected following and an active membership, got ${JSON.stringify(relation)}`);

// ---- 2 ----------------------------------------------------------------------------------------------
maestro('explorer-feed-post.yaml', { EMAIL: email, CLUB_ID: club.id });
const seen = await owner.get(`/v1/posts/${clubPost.id}`);
if (seen.likeCount !== 1 || seen.commentCount !== 1) throw new Error(`expected 1 like and 1 comment, got ${seen.likeCount}/${seen.commentCount}`);
const asStaff = (await owner.get(`/v1/clubs/${club.id}/posts`)).data.find((p) => p.body.startsWith('First time on the wheel'));
if (!asStaff) throw new Error('the member post is missing');
if (asStaff.media.some((x) => x.url)) throw new Error('staff can see media still in moderation');

// ---- 3 ----------------------------------------------------------------------------------------------
const vars = Object.entries({ APP_ID: opts.APP_ID, APP_URL: opts.APP_URL, PASSWORD: opts.PASSWORD, EMAIL: email, CLUB_ID: club.id }).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
console.log('\n▶ explorer-message.yaml (live)');
const live = spawn('maestro', ['--device', opts.DEVICE, 'test', resolve(here, 'explorer-message.yaml'), ...vars], { stdio: 'inherit' });
const done = new Promise((ok) => live.on('exit', (code) => ok(code)));
let conversation;
for (let i = 0; i < 90 && !conversation; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const inbox = (await owner.get(`/v1/conversations?asClubId=${club.id}`)).data;
  conversation = inbox.find((c) => c.lastMessage?.body === 'Hello, is there parking nearby?');
}
if (!conversation) throw new Error('the explorer message never reached the club');
await new Promise((r) => setTimeout(r, 3000));
await owner.post(`/v1/conversations/${conversation.id}/read`, {});
await owner.post(`/v1/conversations/${conversation.id}/messages`, { clientMessageId: crypto.randomUUID(), body: 'Yes, free parking behind the studio.' });
if ((await done) !== 0) {
  console.error('✖ explorer-message.yaml failed');
  process.exit(1);
}

// ---- 4 ----------------------------------------------------------------------------------------------
maestro('club-inbox-reply.yaml', { EMAIL: ownerEmail });
const thread = (await explorer.get(`/v1/conversations/${conversation.id}/messages`)).data;
const fromClub = thread.find((x) => x.body === 'See you at the session!');
if (!fromClub || fromClub.sender.type !== 'club' || fromClub.sender.userId !== null) throw new Error(`expected a reply sent as the club, got ${JSON.stringify(fromClub?.sender)}`);

console.log('\n✔ J5 passed on', opts.DEVICE);
