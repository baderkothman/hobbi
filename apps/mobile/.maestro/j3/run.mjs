#!/usr/bin/env node
// J3 (club onboarding → verification → first published activity) on native, against the isolated
// e2e API (port 3012). Admin is web-only on native, so the admin's decisions go through the API here
// (the web J3 test drives them through the admin UI). Steps:
//   1. register a club account: through A03 in the app on Android; through the API on iOS, then the
//      app signs in (Maestro can't type into an iOS secure field when the simulator shows no software
//      keyboard; the A03 form itself is the same code on both platforms);
//   2. C01 → C03 shows Unverified → C04 photo upload and submit;
//   3. C06 location, C08 activity, C09 session; publishing is refused until verified;
//   4. the admin requests information (API); the club answers in C04;
//   5. the admin approves (API); C03 shows Verified; publishing is refused for the subscription only;
//   6. the admin sets the subscription (Q-07, API); the club publishes; a visitor's search finds it.
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/j3/run.mjs --device <id> --app-id <bundle id>
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const opts = options('.maestro/j3/run.mjs');
const ios = opts.APP_ID === 'host.exp.Exponent' || opts.DEVICE.length > 30;
const { signIn, register, maestro, inMinutes } = harness(opts, dirname(fileURLToPath(import.meta.url)));
const stamp = Date.now().toString(36);
const title = `Native pottery ${stamp}`;
const clubName = `J3 Native Club ${stamp}`;

// ---- 1–2 ---------------------------------------------------------------------------------------
let email;
if (ios) {
  email = await register('club', 'J3 Native Founder');
  maestro('../launch-subflow.yaml', {});
  maestro('../sign-in-subflow.yaml', { EMAIL: email });
} else {
  email = `native-e2e-club-${Date.now()}@example.com`;
  maestro('register-club.yaml', { EMAIL: email });
}
maestro('club-create-verify.yaml', { CLUB: clubName });
const owner = await signIn(email);
const club = (await owner.get('/v1/me/clubs')).data[0];
if (club?.name !== clubName) throw new Error(`expected the club "${clubName}", got ${club?.name}`);
const v1 = await owner.get(`/v1/clubs/${club.id}/verification`);
if (v1.current?.status !== 'submitted' || v1.current.documents.length !== 1) throw new Error(`expected one submitted document, got ${JSON.stringify(v1.current)}`);

// ---- 3 -------------------------------------------------------------------------------------------
maestro('club-build.yaml', { EMAIL: email, TITLE: title });

// ---- 4 -------------------------------------------------------------------------------------------
const admin = await signIn('web-e2e-admin@example.com');
await admin.post(`/v1/admin/verification-requests/${v1.current.id}/request-info`, { note: 'Please add the signed registration extract.' });
maestro('club-respond.yaml', { EMAIL: email });
const v2 = await owner.get(`/v1/clubs/${club.id}/verification`);
if (v2.current?.status !== 'submitted' || !v2.current.responseNote) throw new Error(`expected a response on the request, got ${JSON.stringify(v2.current)}`);

// ---- 5 -------------------------------------------------------------------------------------------
await admin.post(`/v1/admin/verification-requests/${v2.current.id}/approve`);
maestro('club-publish.yaml', { EMAIL: email, TITLE: title });

// ---- 6 -------------------------------------------------------------------------------------------
await admin.put(`/v1/admin/clubs/${club.id}/subscription`, { status: 'active', currentPeriodEnd: inMinutes(60 * 24 * 30), note: 'Native J3 end-to-end test.' });
maestro('club-publish-final.yaml', { EMAIL: email });
const found = await fetch(`${opts.API}/v1/activities?q=${encodeURIComponent(title)}`).then((r) => r.json());
if (!found.data?.some((a) => a.title === title)) throw new Error('the published activity is not discoverable');

console.log('\n✔ J3 passed on', opts.DEVICE);
