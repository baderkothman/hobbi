#!/usr/bin/env node
// Native C20 reminders for one session, (Android only) the C23 CSV saved through the folder picker, and
// C03 overview, C06 location edit and C09 session edit.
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

// C03, C06, C09: overview, a location renamed, a session's capacity raised.
const { activity } = await (async () => ({ activity: (await owner.get(`/v1/clubs/${club.id}/activities?status=published`)).data[0] }))();
const series = await owner.post(`/v1/activities/${activity.id}/series`, {
  frequency: 'weekly', byWeekday: [2], startsOn: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10), localStartTime: '18:30', durationMinutes: 90, timezone: 'Europe/Budapest', capacity: 6,
});
maestro('partials.yaml', { EMAIL: ownerEmail, ACTIVITY_ID: activity.id });
const after = (await owner.get(`/v1/activities/${activity.id}/series`)).data.find((x) => x.id === series.id);
if (JSON.stringify(after?.byWeekday) !== '[2,4]') {
  console.error(`✖ series not edited: ${JSON.stringify(after?.byWeekday)}`);
  process.exit(1);
}
const locations = (await owner.get(`/v1/clubs/${club.id}/locations`)).data;
if (!locations.some((l) => l.name === 'North wall')) {
  console.error('✖ location not renamed');
  process.exit(1);
}
const sessions = (await owner.get(`/v1/activities/${activity.id}/sessions?limit=50`)).data;
if (!sessions.some((x) => x.capacity === 9)) {
  console.error(`✖ session capacity not saved: ${JSON.stringify(sessions.map((x) => x.capacity))}`);
  process.exit(1);
}
console.log('\n✔ Club extras passed on', opts.DEVICE);
