/**
 * Development seed (DATABASE_DESIGN §9): synthetic accounts for local work. Repeatable and
 * additive: rows with the fixed ids are inserted once and never overwritten.
 *
 *   pnpm --filter api build && pnpm --filter api db:seed
 *
 * Refuses to run when NODE_ENV=production or against a non-local database host. Categories are
 * not seeded here: the catalogue ships in a migration so every environment has it. Later
 * milestones extend this file with bookings and more.
 */
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PasswordHasher } from '@nestjs/authentication';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { expandRecurrence, localDate } from '../../modules/activities/zoned-time.js';
import { newTicketCode } from '../../modules/bookings/ticket-code.js';
import { buildPoolConfig } from '../pool-config.js';
import * as schema from '../schema/index.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'postgres', 'host.docker.internal']);

const Env = z.object({
  NODE_ENV: z.string().default('development'),
  DATABASE_URL: z.url(),
  AUTH_PASSWORD_LOG_N: z.coerce.number().int().min(10).max(20).default(17),
});

const SPORTS = '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b01';
const OUTDOORS = '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b02';
const MUSIC = '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b05';

interface SeedAccount {
  id: string;
  email: string;
  accountType: 'explorer' | 'club' | 'admin';
  displayName: string;
  username: string | null;
  dateOfBirth: string | null;
  city: string | null;
  interests: string[];
}

/** Fixed, valid v4 UUIDs so other seeds and docs can reference them. All addresses are example.com. */
export const SEED_ACCOUNTS: SeedAccount[] = [
  { id: '0b8f9a2e-5c1d-4e3f-8a7b-000000000001', email: 'admin@example.com', accountType: 'admin', displayName: 'Hobbi Admin', username: null, dateOfBirth: null, city: null, interests: [] },
  { id: '0b8f9a2e-5c1d-4e3f-8a7b-000000000011', email: 'alex@example.com', accountType: 'explorer', displayName: 'Alex', username: 'alex.explores', dateOfBirth: '1994-05-17', city: 'Budapest', interests: [SPORTS, OUTDOORS] },
  { id: '0b8f9a2e-5c1d-4e3f-8a7b-000000000012', email: 'bea@example.com', accountType: 'explorer', displayName: 'Bea', username: 'bea.plays', dateOfBirth: '1988-11-02', city: 'Debrecen', interests: [MUSIC] },
  { id: '0b8f9a2e-5c1d-4e3f-8a7b-000000000013', email: 'chris@example.com', accountType: 'explorer', displayName: 'Chris', username: null, dateOfBirth: '2001-07-23', city: null, interests: [] },
  { id: '0b8f9a2e-5c1d-4e3f-8a7b-000000000021', email: 'club.owner@example.com', accountType: 'club', displayName: 'Dana (club owner)', username: null, dateOfBirth: '1985-02-14', city: 'Budapest', interests: [] },
];

const CLUB_OWNER = '0b8f9a2e-5c1d-4e3f-8a7b-000000000021';
const SEED_EXPLORER = '0b8f9a2e-5c1d-4e3f-8a7b-000000000011'; // alex@example.com

/** Development clubs: one verified with an active subscription and a location, one just registered. */
export const SEED_CLUBS = [
  {
    id: '0b8f9a2e-5c1d-4e3f-8a7b-0000000000c1',
    slug: 'budapest-climbing',
    name: 'Budapest Climbing Collective',
    description: 'Indoor and outdoor climbing for all levels.',
    verificationStatus: 'verified' as const,
    subscription: 'active' as const,
    location: {
      id: '0b8f9a2e-5c1d-4e3f-8a7b-0000000000d1',
      name: 'Main wall',
      addressLine1: 'Váci út 1',
      city: 'Budapest',
      postalCode: '1132',
      countryCode: 'HU',
      lat: '47.513600',
      lng: '19.057400',
    },
  },
  {
    id: '0b8f9a2e-5c1d-4e3f-8a7b-0000000000c2',
    slug: 'debrecen-chess',
    name: 'Debrecen Chess Circle',
    description: 'Weekly rapid and blitz evenings.',
    verificationStatus: 'unverified' as const,
    subscription: 'inactive' as const,
    location: null,
  },
];

/** A published weekly activity of the verified club; its sessions come from the series rule, relative to today. */
export const SEED_ACTIVITY = {
  id: '0b8f9a2e-5c1d-4e3f-8a7b-0000000000a1',
  seriesId: '0b8f9a2e-5c1d-4e3f-8a7b-0000000000b1',
  clubId: '0b8f9a2e-5c1d-4e3f-8a7b-0000000000c1',
  locationId: '0b8f9a2e-5c1d-4e3f-8a7b-0000000000d1',
  categoryId: SPORTS,
  title: 'Beginner bouldering',
  description: 'Learn the basics on our easiest walls. All gear provided.',
  rule: { frequency: 'weekly' as const, interval: 1, byWeekday: [2, 4], localStartTime: '18:30', durationMinutes: 90, timeZone: 'Europe/Budapest' },
};

export function assertSafeTarget(env: z.infer<typeof Env>): void {
  if (env.NODE_ENV === 'production') throw new Error('Refusing to seed: NODE_ENV=production');
  const host = new URL(env.DATABASE_URL).hostname;
  if (!LOCAL_HOSTS.has(host)) throw new Error(`Refusing to seed a non-local database host (${host})`);
}

type Tx = Parameters<Parameters<ReturnType<typeof drizzle<typeof schema>>['transaction']>[0]>[0];

/** Inserts the seed activity, its series and the series' sessions once; later runs leave them alone. */
async function seedActivity(tx: Tx): Promise<boolean> {
  const a = SEED_ACTIVITY;
  const [created] = await tx
    .insert(schema.activities)
    .values({
      id: a.id,
      clubId: a.clubId,
      categoryId: a.categoryId,
      title: a.title,
      description: a.description,
      status: 'published',
      locationId: a.locationId,
      priceMinor: 3500,
      currency: 'HUF',
      defaultCapacity: 12,
      publishedAt: new Date(),
      createdBy: CLUB_OWNER,
    })
    .onConflictDoNothing()
    .returning({ id: schema.activities.id });
  if (!created) return false;
  const now = new Date();
  const until = new Date(now.getTime() + 90 * 86_400_000);
  const startsOn = localDate(now, a.rule.timeZone);
  await tx.insert(schema.activitySeries).values({
    id: a.seriesId,
    activityId: a.id,
    frequency: a.rule.frequency,
    interval: a.rule.interval,
    byWeekday: a.rule.byWeekday,
    startsOn,
    localStartTime: a.rule.localStartTime,
    durationMinutes: a.rule.durationMinutes,
    timezone: a.rule.timeZone,
    generatedUntil: localDate(until, a.rule.timeZone),
  });
  const occurrences = expandRecurrence({ ...a.rule, startsOn, endsOn: null }, now, until);
  const sessions = await tx.insert(schema.activitySessions).values(
    occurrences.map((o) => ({
      activityId: a.id,
      seriesId: a.seriesId,
      seriesSlot: o.date,
      startsAt: o.startsAt,
      endsAt: o.endsAt,
      timezone: a.rule.timeZone,
      capacity: 12,
    })),
  ).returning({ id: schema.activitySessions.id });
  // Alex holds an approved seat on the first session: counted in reserved_count, with its history.
  const first = sessions[0];
  if (first) {
    const [booking] = await tx
      .insert(schema.bookings)
      .values({ sessionId: first.id, explorerId: SEED_EXPLORER, status: 'approved', ticketCode: newTicketCode(), decidedBy: CLUB_OWNER, decidedAt: now })
      .returning({ id: schema.bookings.id });
    await tx.update(schema.activitySessions).set({ reservedCount: 1 }).where(eq(schema.activitySessions.id, first.id));
    await tx.insert(schema.bookingEvents).values([
      { bookingId: booking!.id, fromStatus: null, toStatus: 'pending', actor: 'explorer', actorUserId: SEED_EXPLORER },
      { bookingId: booking!.id, fromStatus: 'pending', toStatus: 'approved', actor: 'club', actorUserId: CLUB_OWNER },
    ]);
  }
  return true;
}

async function main(): Promise<void> {
  const env = Env.parse(process.env);
  assertSafeTarget(env);

  const pool = new Pool(buildPoolConfig({ url: env.DATABASE_URL, ssl: 'disable', max: 2, queryTimeoutMs: 60_000, applicationName: 'hobbi-seed' }));
  const db = drizzle({ client: pool, schema, casing: 'snake_case' });
  try {
    // One random password per run, hashed once (scrypt at logN 17 costs ~128 MiB per hash).
    const password = randomBytes(9).toString('base64url');
    const passwordHash = await new PasswordHasher({ logN: env.AUTH_PASSWORD_LOG_N }).hash(password);

    const clubsCreated: string[] = [];
    let activitySeeded = false;
    const created = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(schema.users)
        .values(SEED_ACCOUNTS.map((a) => ({ id: a.id, email: a.email, passwordHash, accountType: a.accountType })))
        .onConflictDoNothing()
        .returning({ id: schema.users.id });
      const newIds = new Set(inserted.map((row) => row.id));
      const fresh = SEED_ACCOUNTS.filter((a) => newIds.has(a.id));
      if (fresh.length > 0) {
        await tx
          .insert(schema.userProfiles)
          .values(fresh.map((a) => ({ userId: a.id, displayName: a.displayName, username: a.username, dateOfBirth: a.dateOfBirth, city: a.city })))
          .onConflictDoNothing();
        const interests = fresh.flatMap((a) => a.interests.map((categoryId) => ({ userId: a.id, categoryId })));
        if (interests.length > 0) await tx.insert(schema.userInterests).values(interests).onConflictDoNothing();
      }
      // Clubs for the seeded club account. Verification is set directly here (development data only).
      for (const club of SEED_CLUBS) {
        const [inserted] = await tx
          .insert(schema.clubs)
          .values({ id: club.id, slug: club.slug, name: club.name, description: club.description, verificationStatus: club.verificationStatus, createdBy: CLUB_OWNER })
          .onConflictDoNothing()
          .returning({ id: schema.clubs.id });
        if (!inserted) continue;
        await tx.insert(schema.clubStaff).values({ clubId: club.id, userId: CLUB_OWNER, role: 'owner' }).onConflictDoNothing();
        await tx.insert(schema.clubSettings).values({ clubId: club.id }).onConflictDoNothing();
        await tx
          .insert(schema.clubSubscriptions)
          .values({
            clubId: club.id,
            status: club.subscription,
            currentPeriodEnd: club.subscription === 'active' ? new Date(Date.now() + 30 * 86_400_000) : null,
          })
          .onConflictDoNothing();
        if (club.location) await tx.insert(schema.clubLocations).values({ clubId: club.id, ...club.location }).onConflictDoNothing();
        clubsCreated.push(club.slug);
      }
      activitySeeded = await seedActivity(tx);
      return fresh;
    });

    if (created.length > 0) {
      console.log(`Seeded ${created.length} account(s): ${created.map((a) => `${a.email} (${a.accountType})`).join(', ')}`);
      // Shown once, for local development only; accounts seeded on earlier runs keep their password.
      console.log(`Development password for these accounts: ${password}`);
    } else {
      console.log('Seed accounts already present; nothing changed (their passwords are unchanged).');
    }
    if (clubsCreated.length > 0) console.log(`Seeded clubs: ${clubsCreated.join(', ')} (owner club.owner@example.com)`);
    if (activitySeeded) console.log(`Seeded activity: ${SEED_ACTIVITY.title} (weekly series, sessions for the next 90 days; alex@example.com holds an approved booking on the first)`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
