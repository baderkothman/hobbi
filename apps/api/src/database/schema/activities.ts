import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { categories } from './catalog.js';
import { clubLocations, clubs } from './clubs.js';
import { activityStatus, seriesFrequency, seriesStatus, sessionStatus } from './enums.js';
import { users } from './identity.js';
import { media } from './media.js';

/** PostgreSQL full-text vector (D-015); generated, so it can never drift from its sources. */
export const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
};

/** DATABASE_DESIGN §2.2. Price is informational only: no payments in the app (BR-ACT-10). */
export const activities = pgTable(
  'activities',
  {
    id: uuid().primaryKey().defaultRandom(),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'restrict' }),
    categoryId: uuid()
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    title: text().notNull(),
    description: text(),
    status: activityStatus().notNull().default('draft'),
    locationId: uuid().references(() => clubLocations.id, { onDelete: 'restrict' }),
    priceMinor: integer(),
    currency: text(),
    defaultCapacity: integer(),
    coverMediaId: uuid().references(() => media.id, { onDelete: 'set null' }),
    /** Set by an admin unpublish (M13); the club cannot republish (BR-ACT-3). */
    unpublishedByAdmin: boolean().notNull().default(false),
    searchVector: tsvector().generatedAlwaysAs(
      sql`to_tsvector('simple'::regconfig, coalesce("title", '') || ' ' || coalesce("description", ''))`,
    ),
    publishedAt: timestamp({ withTimezone: true }),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    index('activities_club_idx').on(t.clubId, t.status, t.createdAt),
    index('activities_published_category_idx').on(t.categoryId).where(sql`${t.status} = 'published'`),
    index('activities_search_idx').using('gin', t.searchVector).where(sql`${t.status} = 'published'`),
    check('activities_price_ck', sql`${t.priceMinor} IS NULL OR ${t.priceMinor} >= 0`),
    check('activities_price_currency_ck', sql`(${t.priceMinor} IS NULL) = (${t.currency} IS NULL)`),
    check('activities_currency_ck', sql`${t.currency} IS NULL OR ${t.currency} ~ '^[A-Z]{3}$'`),
    check('activities_capacity_ck', sql`${t.defaultCapacity} IS NULL OR ${t.defaultCapacity} > 0`),
  ],
);

/** A recurrence that generates sessions on a rolling 90-day horizon (BR-ACT-9). */
export const activitySeries = pgTable(
  'activity_series',
  {
    id: uuid().primaryKey().defaultRandom(),
    activityId: uuid()
      .notNull()
      .references(() => activities.id, { onDelete: 'cascade' }),
    frequency: seriesFrequency().notNull(),
    interval: smallint().notNull().default(1),
    byWeekday: smallint().array().notNull().default(sql`'{}'`),
    startsOn: date({ mode: 'string' }).notNull(),
    endsOn: date({ mode: 'string' }),
    localStartTime: text().notNull(),
    durationMinutes: integer().notNull(),
    timezone: text().notNull(),
    capacity: integer(),
    locationId: uuid().references(() => clubLocations.id, { onDelete: 'restrict' }),
    status: seriesStatus().notNull().default('active'),
    generatedUntil: date({ mode: 'string' }),
    ...timestamps,
  },
  (t) => [
    index('activity_series_activity_idx').on(t.activityId),
    index('activity_series_active_idx').on(t.generatedUntil).where(sql`${t.status} = 'active'`),
    check('activity_series_interval_ck', sql`${t.interval} BETWEEN 1 AND 4`),
    check('activity_series_duration_ck', sql`${t.durationMinutes} BETWEEN 15 AND 1440`),
    check('activity_series_time_ck', sql`${t.localStartTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`),
    check('activity_series_capacity_ck', sql`${t.capacity} IS NULL OR ${t.capacity} > 0`),
  ],
);

/**
 * Bookable occurrences. `reserved_count` is the seat counter that makes overbooking impossible
 * (DATABASE_DESIGN §8): only ever changed by guarded single statements, never above capacity.
 */
export const activitySessions = pgTable(
  'activity_sessions',
  {
    id: uuid().primaryKey().defaultRandom(),
    activityId: uuid()
      .notNull()
      .references(() => activities.id, { onDelete: 'cascade' }),
    seriesId: uuid().references(() => activitySeries.id, { onDelete: 'set null' }),
    /**
     * The local date of the series occurrence this was generated for. Kept when the session is
     * moved, so a series yields at most one session per local date and never regenerates one.
     */
    seriesSlot: date({ mode: 'string' }),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    timezone: text().notNull(),
    locationId: uuid().references(() => clubLocations.id, { onDelete: 'restrict' }),
    capacity: integer().notNull(),
    reservedCount: integer().notNull().default(0),
    status: sessionStatus().notNull().default('scheduled'),
    cancelledReason: text(),
    /** Edited by hand: later series edits leave it alone. */
    seriesOverridden: boolean().notNull().default(false),
    ...timestamps,
  },
  (t) => [
    index('activity_sessions_activity_idx').on(t.activityId, t.startsAt),
    index('activity_sessions_upcoming_idx').on(t.startsAt).where(sql`${t.status} = 'scheduled'`),
    uniqueIndex('activity_sessions_series_slot_uq').on(t.seriesId, t.seriesSlot).where(sql`${t.seriesId} IS NOT NULL`),
    check('activity_sessions_capacity_ck', sql`${t.capacity} > 0`),
    check('activity_sessions_reserved_ck', sql`${t.reservedCount} BETWEEN 0 AND ${t.capacity}`),
    check('activity_sessions_time_ck', sql`${t.endsAt} > ${t.startsAt}`),
  ],
);
