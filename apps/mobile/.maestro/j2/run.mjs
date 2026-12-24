#!/usr/bin/env node
// J2 (waitlist offer) on native, end to end against the isolated e2e API (port 3012).
//   1. seeds a verified club with a free, capacity-1 session 26 hours out (offers are only made more
//      than 2 hours before the start), and a holder whose pending booking fills it;
//   2. accept: the explorer joins the waitlist in the app; the holder cancels (API); the offer
//      arrives over realtime (bell badge), opens from E20 into E10, and Accept opens a Pending booking;
//   3. decline: a second explorer is offered the spot (API setup) and declines it in E10;
//   4. expired: a third explorer's offer is ended with the guarded SQL helper, and E10 shows
//      "offer ended" (the web test also covers Accept racing the deadline: OFFER_EXPIRED).
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/j2/run.mjs --device <id> --app-id <bundle id>
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const opts = options('.maestro/j2/run.mjs');
const { signIn, register, seedClub, expireOffer, maestro } = harness(opts, dirname(fileURLToPath(import.meta.url)));

const title = `Native waitlist ${Date.now().toString(36)}`;
const { session } = await seedClub({ title, ownerName: 'J2 Native Founder', price: { amountMinor: 0, currency: 'EUR' }, capacity: 1, startsInMinutes: 26 * 60 });
const explorerAccount = async (name) => {
  const email = await register('explorer', name);
  return { email, api: await signIn(email) };
};
const fill = async (name) => {
  const holder = await explorerAccount(name);
  const booking = await holder.api.post(`/v1/sessions/${session.id}/bookings`, {});
  return { holder, bookingId: booking.id };
};
const entryOf = async (account) => (await account.api.get(`/v1/me/waitlist-entries?sessionId=${session.id}`)).data[0];
console.log(`seeded: "${title}", session ${session.id}`);

// ---- accept ---------------------------------------------------------------------------------
const first = await fill('J2 Seat Holder');
const waiter = await explorerAccount('J2 Native Waiter');
maestro('explorer-join.yaml', { EMAIL: waiter.email, TITLE: title });
if ((await entryOf(waiter))?.status !== 'waiting') throw new Error('expected the explorer to be waiting');
await first.holder.api.post(`/v1/bookings/${first.bookingId}/cancel`, {});
maestro('explorer-accept.yaml', { EMAIL: waiter.email });
const accepted = (await waiter.api.get('/v1/me/bookings?when=upcoming')).data.find((b) => b.session.id === session.id);
if (accepted?.status !== 'pending') throw new Error(`expected a pending booking after accepting, got ${accepted?.status}`);

// ---- decline (the accepted booking now holds the seat) -------------------------------------------
const decliner = await explorerAccount('J2 Native Decliner');
await decliner.api.post(`/v1/sessions/${session.id}/waitlist-entries`, {});
await waiter.api.post(`/v1/bookings/${accepted.id}/cancel`, {});
if ((await entryOf(decliner))?.status !== 'offered') throw new Error('expected an offer for the decliner');
maestro('explorer-decline.yaml', { EMAIL: decliner.email });
if ((await entryOf(decliner))?.status !== 'declined') throw new Error('expected the entry to be declined');

// ---- expired ---------------------------------------------------------------------------------
const second = await fill('J2 Second Holder');
const late = await explorerAccount('J2 Native Late');
await late.api.post(`/v1/sessions/${session.id}/waitlist-entries`, {});
await second.holder.api.post(`/v1/bookings/${second.bookingId}/cancel`, {});
const lateEntry = await entryOf(late);
if (lateEntry?.status !== 'offered') throw new Error('expected an offer for the late explorer');
await expireOffer(lateEntry.id);
maestro('explorer-expired.yaml', { EMAIL: late.email, ENTRY: lateEntry.id, SESSION: session.id });

console.log('\n✔ J2 passed on', opts.DEVICE);
