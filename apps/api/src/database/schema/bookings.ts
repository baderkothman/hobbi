import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { activitySessions } from './activities.js';
import { attendanceStatus, bookingActor, bookingStatus, checkinMethod, waitlistStatus } from './enums.js';
import { users } from './identity.js';

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
};

/**
 * One seat request (BR-BKG-*). Rows are never deleted: sessions with bookings cannot be deleted
 * (`restrict`), and anonymized explorers keep theirs (DATABASE_DESIGN §7). Seats held are counted
 * in `activity_sessions.reserved_count` (DATABASE_DESIGN §8).
 */
export const bookings = pgTable(
  'bookings',
  {
    id: uuid().primaryKey().defaultRandom(),
    sessionId: uuid()
      .notNull()
      .references(() => activitySessions.id, { onDelete: 'restrict' }),
    explorerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: bookingStatus().notNull().default('pending'),
    note: text(),
    /** Issued on approval and kept for the booking's life; unique within the session (BR-BKG-6, FD-17). */
    ticketCode: text(),
    decidedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    decidedAt: timestamp({ withTimezone: true }),
    cancelledBy: bookingActor(),
    /** Rejection or cancellation reason. */
    reason: text(),
    cancelledAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('bookings_one_active_uq').on(t.sessionId, t.explorerId).where(sql`${t.status} IN ('pending', 'approved')`),
    uniqueIndex('bookings_session_ticket_uq').on(t.sessionId, t.ticketCode),
    index('bookings_explorer_idx').on(t.explorerId, t.createdAt),
    index('bookings_session_idx').on(t.sessionId, t.status),
    check('bookings_ticket_ck', sql`${t.status} <> 'approved' OR ${t.ticketCode} IS NOT NULL`),
    check('bookings_cancel_ck', sql`(${t.status} = 'cancelled') = (${t.cancelledAt} IS NOT NULL)`),
  ],
);

/** Append-only history: every status change with its actor (BR-BKG-11). `actorUserId` is null for the system. */
export const bookingEvents = pgTable(
  'booking_events',
  {
    id: uuid().primaryKey().defaultRandom(),
    bookingId: uuid()
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    fromStatus: bookingStatus(),
    toStatus: bookingStatus().notNull(),
    actor: bookingActor().notNull(),
    actorUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    reason: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('booking_events_booking_idx').on(t.bookingId, t.createdAt)],
);

/** First-in-first-out queue for a full session (BR-WL-*). An `offered` entry holds a seat. */
export const waitlistEntries = pgTable(
  'waitlist_entries',
  {
    id: uuid().primaryKey().defaultRandom(),
    sessionId: uuid()
      .notNull()
      .references(() => activitySessions.id, { onDelete: 'restrict' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: waitlistStatus().notNull().default('waiting'),
    offeredAt: timestamp({ withTimezone: true }),
    offerExpiresAt: timestamp({ withTimezone: true }),
    /** Staff member who offered by hand (BR-WL-4); null for automatic hand-overs. */
    offeredBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    bookingId: uuid().references(() => bookings.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('waitlist_one_active_uq').on(t.sessionId, t.userId).where(sql`${t.status} IN ('waiting', 'offered')`),
    index('waitlist_queue_idx').on(t.sessionId, t.status, t.createdAt),
    index('waitlist_user_idx').on(t.userId, t.createdAt),
    index('waitlist_offer_expiry_idx').on(t.offerExpiresAt).where(sql`${t.status} = 'offered'`),
    check('waitlist_offer_ck', sql`${t.status} <> 'offered' OR (${t.offeredAt} IS NOT NULL AND ${t.offerExpiresAt} IS NOT NULL)`),
  ],
);

/** One record per approved booking (BR-ATT-2). */
export const attendanceRecords = pgTable('attendance_records', {
  bookingId: uuid()
    .primaryKey()
    .references(() => bookings.id, { onDelete: 'restrict' }),
  status: attendanceStatus().notNull(),
  method: checkinMethod().notNull(),
  recordedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
  recordedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
