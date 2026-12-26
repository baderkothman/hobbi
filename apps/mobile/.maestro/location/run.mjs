#!/usr/bin/env node
// E02 "Near me" and E23 profile location on native (expo-location), against the isolated e2e API.
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/location/run.mjs --device <id> --app-id <bundle id>
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const opts = options('.maestro/location/run.mjs');
const { signIn, register, seedClub, maestro } = harness(opts, here);
const title = `Near native ${Date.now().toString(36)}`;
await seedClub({ title, startsInMinutes: 26 * 60 });
const email = await register('explorer', 'Native Near');
maestro('near-me.yaml', { EMAIL: email, TITLE: title });
const me = await (await signIn(email)).get('/v1/me');
if (!me.location || Math.abs(me.location.lat - 47.498) > 0.01 || Math.abs(me.location.lng - 19.04) > 0.01) {
  console.error(`✖ profile location not saved: ${JSON.stringify(me.location)}`);
  process.exit(1);
}
console.log('\n✔ Location passed on', opts.DEVICE);
