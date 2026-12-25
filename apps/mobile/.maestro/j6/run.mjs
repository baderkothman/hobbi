#!/usr/bin/env node
// J6 (moderation and appeal) on native, against the isolated e2e API (port 3012). Admin screens are
// web-only (FD-03), so the admin's decisions go through the admin API; the explorer's side is the app.
//   1. an explorer posts an image (API upload); the admin rejects it with a reason;
//   2. the explorer opens the `moderation.decided` notification into E29, sees Rejected, and appeals;
//   3. the admin approves the appeal; E29 shows Approved, and only now can another person see it.
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/j6/run.mjs --device <id> --app-id <bundle id>
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const opts = options('.maestro/j6/run.mjs');
const { signIn, register, maestro } = harness(opts, here);
const PNG = readFileSync(resolve(here, '../assets/verification-document.png'));

const email = await register('explorer', 'J6 Native Potter');
const explorer = await signIn(email);
const viewer = await signIn(await register('explorer', 'J6 Native Viewer'));
const admin = await signIn('web-e2e-admin@example.com');

const started = await explorer.post('/v1/media/uploads', { purpose: 'post', contentType: 'image/png', sizeBytes: PNG.length });
const put = await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: PNG });
if (!put.ok) throw new Error(`upload PUT: ${put.status}`);
const mediaId = (await explorer.post(`/v1/media/${started.media.id}/complete`)).id;
const postId = (await explorer.post('/v1/posts', { body: 'Native glaze test.', visibility: 'public', mediaIds: [mediaId] })).id;
const seen = async () => (await viewer.get(`/v1/posts/${postId}`)).media.find((x) => x.mediaId === mediaId)?.url ?? null;

const caseFor = async (kind) => {
  for (let i = 0; i < 30; i++) {
    const found = (await admin.get(`/v1/admin/moderation-cases?kind=${kind}&status=open&limit=100`)).data.find((c) => c.media.id === mediaId);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`no open ${kind} case for ${mediaId}`);
};
await admin.post(`/v1/admin/moderation-cases/${(await caseFor('initial')).id}/reject`, { reason: 'The image is unrelated to the activity.' });
console.log(`seeded: media ${mediaId} rejected`);

maestro('explorer-appeal.yaml', { EMAIL: email });
const mine = await explorer.get(`/v1/media/${mediaId}`);
if (mine.appealStatus !== 'open') throw new Error(`expected an open appeal, got ${mine.appealStatus}`);
if (await seen()) throw new Error('rejected media must stay private');

await admin.post(`/v1/admin/moderation-cases/${(await caseFor('appeal')).id}/approve`);
maestro('explorer-approved.yaml', { EMAIL: email, MEDIA_ID: mediaId });
if (!(await seen())) throw new Error('approved media should be visible to others');
console.log('\n✔ J6 native passed');
