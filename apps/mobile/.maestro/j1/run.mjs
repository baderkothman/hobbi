#!/usr/bin/env node
// J1 on native, end to end against the isolated e2e API (scripts/e2e-api.mjs, port 3012).
//
// Maestro can't run SQL or share state between accounts, so this script drives it:
//   1. seeds, through the API: a fresh club owner and explorer, a club with a location, a verified
//      club (document upload, admin approval), an active subscription (admin-only, Q-07) and a
//      published activity with a session starting in 30 minutes (Europe/Budapest);
//   2. explorer (Maestro): discover, search, open the activity, request a spot, see Pending;
//   3. club (Maestro): approve the request (C10);
//   4. explorer (Maestro): open the ticket; the code shown must match the API's;
//   5. club (Maestro): check the explorer in by ticket code (C11);
//   6. ends the session with one SQL update on the local hobbi_e2e database (test harness only;
//      refuses a non-local database), then the explorer (Maestro) posts a review.
// Club setup screens (C01, C03, C04, C06–C09) aren't on native yet, so step 1 uses the API.
//
// Usage (from apps/mobile):
//   E2E_PASSWORD=… node .maestro/j1/run.mjs --device <udid|emulator-5554> --app-id host.exp.Exponent|host.exp.exponent
//     [--app-url exp://127.0.0.1:8081] [--api http://localhost:3012]
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const opts = options('.maestro/j1/run.mjs');
const { DEVICE } = opts;
const { signIn, register, seedClub, endSession, maestro } = harness(opts, dirname(fileURLToPath(import.meta.url)));

// ---- 1. Seed -------------------------------------------------------------------------------
const stamp = Date.now().toString(36);
const title = `Native bouldering ${stamp}`;
const { owner, ownerEmail: clubEmail, activity, session } = await seedClub({ title, ownerName: 'J1 Native Founder' });
const explorerEmail = await register('explorer', 'J1 Native Climber');
console.log(`seeded: activity "${title}", session ${session.id}`);

// ---- 2–6. The journey -----------------------------------------------------------------------
maestro('explorer-request.yaml', { EMAIL: explorerEmail, TITLE: title });
maestro('club-approve.yaml', { EMAIL: clubEmail, NAME: 'J1 Native Climber' });

const explorer = await signIn(explorerEmail);
const booking = (await explorer.get('/v1/me/bookings?when=upcoming')).data.find((b) => b.session.id === session.id);
if (booking?.status !== 'approved') throw new Error(`expected an approved booking, got ${booking?.status}`);
const { ticketCode } = await explorer.get(`/v1/bookings/${booking.id}/ticket`);

maestro('explorer-ticket.yaml', { EMAIL: explorerEmail, TICKET: ticketCode });
maestro('club-checkin.yaml', { EMAIL: clubEmail, TICKET: ticketCode, NAME: 'J1 Native Climber' });
const roster = await owner.get(`/v1/sessions/${session.id}/participants`);
if (roster.data[0]?.attendance?.status !== 'present') throw new Error(`expected attendance present, got ${JSON.stringify(roster.data[0]?.attendance)}`);

await endSession(session.id);
maestro('explorer-review.yaml', { EMAIL: explorerEmail, TITLE: title });
const reviews = await explorer.get('/v1/me/reviews');
if (!reviews.data.some((r) => r.activity?.id === activity.id && r.rating === 5)) throw new Error('the review was not stored');

console.log('\n✔ J1 passed on', DEVICE);
