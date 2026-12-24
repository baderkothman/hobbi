#!/usr/bin/env node
// J4 (the club's booking decisions and session day) on native, against the isolated e2e API.
// Explorers act through the API (their screens are covered by J1 and J2); the club works in the
// app, and the API is checked after each club step:
//   1. roster → the session's requests → reject; the freed seat is offered to the waiter (BR-WL-3);
//   2. the waiter accepts (API); the club approves and sends an announcement (BR-ATT-3);
//   3. someone new joins the waitlist (API); the club removes them (C12) and cancels the approved
//      booking with a reason (BR-BKG-7).
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/j4/run.mjs --device <id> --app-id <bundle id>
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const opts = options('.maestro/j4/run.mjs');
const { signIn, register, seedClub, maestro } = harness(opts, dirname(fileURLToPath(import.meta.url)));
const title = `Native session day ${Date.now().toString(36)}`;
const { owner, ownerEmail, session } = await seedClub({ title, ownerName: 'J4 Native Club', price: { amountMinor: 0, currency: 'EUR' }, capacity: 1, startsInMinutes: 26 * 60 });
const explorer = async (name) => {
  const email = await register('explorer', name);
  return { email, api: await signIn(email) };
};
const first = await explorer('J4 Native First');
const firstBooking = await first.api.post(`/v1/sessions/${session.id}/bookings`, { note: 'Can I bring a friend next time?' });
const waiter = await explorer('J4 Native Waiter');
const waiterEntry = await waiter.api.post(`/v1/sessions/${session.id}/waitlist-entries`, {});

maestro('club-filter-reject.yaml', { EMAIL: ownerEmail });
if ((await first.api.get(`/v1/bookings/${firstBooking.id}`)).status !== 'rejected') throw new Error('expected the first booking to be rejected');
const offered = (await waiter.api.get(`/v1/me/waitlist-entries?sessionId=${session.id}`)).data.find((e) => e.id === waiterEntry.id);
if (offered?.status !== 'offered') throw new Error(`expected the freed seat to be offered, got ${offered?.status}`);

const accepted = await waiter.api.post(`/v1/waitlist-entries/${waiterEntry.id}/accept`, {});
maestro('club-approve-announce.yaml', { EMAIL: ownerEmail, NAME: 'J4 Native Waiter' });
if ((await waiter.api.get(`/v1/bookings/${accepted.id}`)).status !== 'approved') throw new Error('expected the waiter to be approved');
const notes = (await waiter.api.get('/v1/notifications')).data;
if (!notes.some((n) => n.type === 'announcement' && n.body.includes('warm clothes'))) throw new Error('the announcement did not reach the participant');

const late = await explorer('J4 Native Late');
const lateEntry = await late.api.post(`/v1/sessions/${session.id}/waitlist-entries`, {});
maestro('club-waitlist-cancel.yaml', { EMAIL: ownerEmail, LATE: 'J4 Native Late' });
const lateNow = (await late.api.get(`/v1/me/waitlist-entries?sessionId=${session.id}`)).data.find((e) => e.id === lateEntry.id);
if (lateNow?.status !== 'removed') throw new Error(`expected the late entry to be removed, got ${lateNow?.status}`);
const cancelled = await waiter.api.get(`/v1/bookings/${accepted.id}`);
if (cancelled.status !== 'cancelled' || cancelled.reason !== 'The instructor is ill.') throw new Error(`expected a cancellation with the reason, got ${cancelled.status} ${cancelled.reason}`);
void owner;

console.log('\n✔ J4 passed on', opts.DEVICE);
