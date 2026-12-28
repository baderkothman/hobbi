#!/usr/bin/env node
// P2.1 offline ticket: save the approved ticket while online, stop the e2e API, then start the app
// cold and open the ticket from the phone. Stops the API process on port 3012 (restart it afterwards).
import { execSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const opts = options('.maestro/offline/run.mjs');
const { DEVICE } = opts;
const { signIn, register, seedClub, maestro } = harness(opts, dirname(fileURLToPath(import.meta.url)));

const title = `Offline ticket ${Date.now().toString(36)}`;
const { owner, session } = await seedClub({ title, startsInMinutes: 26 * 60 });
const email = await register('explorer', 'Offline Climber');
const explorer = await signIn(email);
const booking = await explorer.post(`/v1/sessions/${session.id}/bookings`, {});
await owner.post(`/v1/bookings/${booking.id}/approve`);
const ticket = await explorer.get(`/v1/bookings/${booking.id}/ticket`);

maestro('open-ticket.yaml', { EMAIL: email, TITLE: title });
const pid = execSync('lsof -tiTCP:3012 -sTCP:LISTEN').toString().trim();
if (!pid) throw new Error('no e2e API on port 3012');
execSync(`kill ${pid}`);
console.log('e2e API stopped');
maestro('cold-start.yaml', { CODE: ticket.ticketCode });
console.log(`✔ Offline ticket passed on ${DEVICE}`);
