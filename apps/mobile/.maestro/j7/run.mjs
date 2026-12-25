#!/usr/bin/env node
// J7 (safety) on native, against the isolated e2e API (port 3012). Admin screens are web-only (FD-03),
// so the admin's removal goes through the admin API; everything else is the app.
//   1. the explorer reports a post (E27), blocks a person (E16 → E26), reports that person's message
//      from the read-only thread, and unblocks;
//   2. the club hides the reported post and escalates a second report in C16 (no reporter shown);
//   3. the admin removes the escalated post; its author gets `content.removed`.
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/j7/run.mjs --device <id> --app-id <bundle id>
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const opts = options('.maestro/j7/run.mjs');
const { signIn, register, seedClub, maestro } = harness(opts, here);
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const status = async (session, path) => session.get(path).then(() => 200, (e) => Number(/: (\d{3})/.exec(e.message)?.[1] ?? 0));

const { owner, ownerEmail, club } = await seedClub({ title: `J7 Native ${Date.now()}` });
const reporterEmail = await register('explorer', 'J7 Native Reporter');
const reporter = await signIn(reporterEmail);
const author = await signIn(await register('explorer', 'J7 Native Author'));
const pest = await signIn(await register('explorer', 'J7 Native Pest'));
const bystander = await signIn(await register('explorer', 'J7 Native Bystander'));
for (const member of [reporter, author]) {
  const m = await member.post(`/v1/clubs/${club.id}/membership-requests`);
  if (m.status === 'pending') await owner.post(`/v1/membership-requests/${m.id}/approve`);
}
const spamPost = (await author.post('/v1/posts', { body: 'Buy cheap followers at my site!', visibility: 'public', communityClubId: club.id })).id;
const nastyPost = (await author.post('/v1/posts', { body: 'Something nasty about another member.', visibility: 'public', communityClubId: club.id })).id;
const [reporterId, pestId, authorId] = await Promise.all([reporter.get('/v1/me'), pest.get('/v1/me'), author.get('/v1/me')]).then((xs) => xs.map((x) => x.id));
await pest.put(`/v1/users/${reporterId}/follow`);
const conversationId = (await pest.post('/v1/conversations', { userId: reporterId })).id;
const message = await pest.post(`/v1/conversations/${conversationId}/messages`, { clientMessageId: crypto.randomUUID(), body: 'Answer me right now.' });
console.log(`seeded: club ${club.id}, posts ${spamPost} and ${nastyPost}, conversation ${conversationId}`);

maestro('explorer-report-block.yaml', { EMAIL: reporterEmail, POST_ID: spamPost, PEST_ID: pestId, PEST_NAME: 'J7 Native Pest', CONVERSATION_ID: conversationId });
const admin = await signIn('web-e2e-admin@example.com');
const messageReports = (await admin.get('/v1/admin/reports?targetType=message&limit=100')).data.filter((r) => r.targetId === message.id);
assert(messageReports.length === 1, 'the message report should reach the admins');
assert((await reporter.get('/v1/me/blocks')).data.length === 0, 'unblocked in E26');
assert(!(await reporter.get(`/v1/users/${pestId}`)).viewer.followsYou, 'a block ends follows, and unblocking does not restore them');

// A second report, about the other post, for the club to escalate.
await reporter.post('/v1/reports', { targetType: 'post', targetId: nastyPost, reason: 'harassment', details: 'Targets another member.' });
maestro('club-reports.yaml', { EMAIL: ownerEmail, REPORTER_NAME: 'J7 Native Reporter' });
assert((await status(bystander, `/v1/posts/${spamPost}`)) === 404, 'the hidden post is gone for others');
const escalated = (await owner.get(`/v1/clubs/${club.id}/reports?status=escalated`)).data.find((r) => r.targetId === nastyPost);
assert(escalated, 'the second report is escalated');
assert(!JSON.stringify(await owner.get(`/v1/clubs/${club.id}/reports?status=dismissed`)).includes('J7 Native Reporter'), 'the club never sees the reporter');

await admin.post(`/v1/admin/reports/${escalated.id}/remove-content`, { reason: 'Harassment of another member.' });
assert((await status(bystander, `/v1/posts/${nastyPost}`)) === 404, 'the removed post is gone');
const notices = (await author.get('/v1/notifications?limit=20')).data.filter((n) => n.type === 'content.removed');
assert(notices.length === 1 && !JSON.stringify(notices).includes('J7 Native Reporter'), 'the author is told, without the reporter');
assert(authorId, 'author id');
console.log('\n✔ J7 native passed');
