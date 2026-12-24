import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { clubs } from './clubs.js';
import { reportReason, reportStatus, reportTarget } from './enums.js';
import { users } from './identity.js';

/** Explorer → explorer follows (BR-SOC-1). Friends are pairs following each other (BR-SOC-3). */
export const userFollows = pgTable(
  'user_follows',
  {
    followerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    followeeId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.followerId, t.followeeId] }),
    index('user_follows_followee_idx').on(t.followeeId, t.createdAt),
    check('user_follows_not_self_ck', sql`${t.followerId} <> ${t.followeeId}`),
  ],
);

/** Explorer → club follows. `muted` keeps the follow but silences promotions and feed posts (BR-SOC-2). */
export const clubFollows = pgTable(
  'club_follows',
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    muted: boolean().notNull().default(false),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.clubId] }), index('club_follows_club_idx').on(t.clubId, t.createdAt)],
);

/** User → user blocks (BR-SAF-1). Either direction hides each from the other. */
export const userBlocks = pgTable(
  'user_blocks',
  {
    blockerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    index('user_blocks_blocked_idx').on(t.blockedId),
    check('user_blocks_not_self_ck', sql`${t.blockerId} <> ${t.blockedId}`),
  ],
);

/**
 * Reports (BR-SAF-2..4). Polymorphic target without a foreign key. `club_id` is set only for
 * content inside a club community (M9), never for reports about a club itself, its activities or
 * its media, so a club never sees reports filed against it (BR-SAF-4).
 */
export const reports = pgTable(
  'reports',
  {
    id: uuid().primaryKey().defaultRandom(),
    reporterUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    targetType: reportTarget().notNull(),
    targetId: uuid().notNull(),
    clubId: uuid().references(() => clubs.id, { onDelete: 'set null' }),
    reason: reportReason().notNull(),
    details: text(),
    status: reportStatus().notNull(),
    handledBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    handledAt: timestamp({ withTimezone: true }),
    resolutionNote: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('reports_one_open_uq').on(t.reporterUserId, t.targetType, t.targetId).where(sql`${t.status} IN ('open', 'escalated')`),
    index('reports_queue_idx').on(t.status, t.createdAt),
    index('reports_club_idx').on(t.clubId, t.status).where(sql`${t.clubId} IS NOT NULL`),
    index('reports_target_idx').on(t.targetType, t.targetId),
    check('reports_details_ck', sql`${t.details} IS NULL OR char_length(${t.details}) <= 1000`),
  ],
);
