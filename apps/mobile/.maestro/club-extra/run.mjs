#!/usr/bin/env node
// Native C20 reminders for one session, and (Android only) the C23 CSV saved through the folder picker.
// Usage (from apps/mobile): E2E_PASSWORD=… node .maestro/club-extra/run.mjs --device <id> --app-id <bundle id>
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness, options } from '../lib/e2e.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const opts = options('.maestro/club-extra/run.mjs');
const { seedClub, maestro } = harness(opts, here);
const { owner, ownerEmail, club, session } = await seedClub({ title: `Club extra ${Date.now().toString(36)}`, startsInMinutes: 2 * 24 * 60 });

maestro('campaign-reminder.yaml', { EMAIL: ownerEmail });
const reminder = (await owner.get(`/v1/clubs/${club.id}/campaigns`)).data.find((c) => c.title === 'See you tomorrow');
if (!reminder || reminder.type !== 'activity_reminder' || reminder.sessionId !== session.id) {
  console.error(`✖ reminder not saved for the session: ${JSON.stringify(reminder)}`);
  process.exit(1);
}
if (opts.APP_ID === 'host.exp.exponent') maestro('export-android.yaml', { EMAIL: ownerEmail });
console.log('\n✔ Club extras passed on', opts.DEVICE);
