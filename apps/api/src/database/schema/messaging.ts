import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { activities, activitySessions } from './activities.js';
import { clubs } from './clubs.js';
import { conversationKind, messageKind } from './enums.js';
import { users } from './identity.js';

/**
 * Direct conversations (BR-MSG-1): explorer ↔ explorer or explorer ↔ club. `direct_key` makes the
 * pair unique, so opening an existing conversation returns it: `u:<smaller id>:<larger id>` or
 * `c:<club id>:<user id>`. `last_message_at` orders inboxes and is null until the first message.
 */
export const conversations = pgTable(
  'conversations',
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: conversationKind().notNull(),
    directKey: text().notNull(),
    clubId: uuid().references(() => clubs.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastMessageAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex('conversations_direct_key_uq').on(t.directKey),
    check('conversations_club_ck', sql`(${t.kind} = 'user_club') = (${t.clubId} IS NOT NULL)`),
  ],
);

/**
 * One row per side. The club side is one row shared by the club's staff (BR-MSG-2): read state and
 * mute belong to the club, not to a staff member. The read position is a message, compared by
 * `(created_at, id)`, and only moves forwards (BR-MSG-5).
 */
export const conversationParticipants = pgTable(
  'conversation_participants',
  {
    id: uuid().primaryKey().defaultRandom(),
    conversationId: uuid()
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: uuid().references(() => users.id, { onDelete: 'cascade' }),
    clubId: uuid().references(() => clubs.id, { onDelete: 'cascade' }),
    lastReadAt: timestamp({ withTimezone: true }),
    lastReadMessageId: uuid().references((): AnyPgColumn => messages.id, { onDelete: 'set null' }),
    muted: boolean().notNull().default(false),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('conversation_participants_user_uq').on(t.conversationId, t.userId),
    uniqueIndex('conversation_participants_club_uq').on(t.conversationId, t.clubId),
    index('conversation_participants_user_idx').on(t.userId),
    index('conversation_participants_club_idx').on(t.clubId),
    check('conversation_participants_side_ck', sql`num_nonnulls(${t.userId}, ${t.clubId}) = 1`),
  ],
);

/** A club's message to the participants of one activity or session (BR-MSG-6); one message per recipient points here. */
export const messageBroadcasts = pgTable(
  'message_broadcasts',
  {
    id: uuid().primaryKey().defaultRandom(),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    activityId: uuid()
      .notNull()
      .references(() => activities.id, { onDelete: 'cascade' }),
    sessionId: uuid().references(() => activitySessions.id, { onDelete: 'cascade' }),
    senderUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    body: text().notNull(),
    recipientCount: integer().notNull().default(0),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('message_broadcasts_club_idx').on(t.clubId, t.createdAt)],
);

/**
 * Messages (BR-MSG-4). `sender_club_id` is set when staff send as the club; `sender_user_id` then
 * records which staff member, for the club's own audit, and is never shown to the other side.
 * `(sender_user_id, client_message_id)` makes sends idempotent; broadcast copies have no
 * `client_message_id`. Kept when the sender is anonymized (Q-09).
 */
export const messages = pgTable(
  'messages',
  {
    id: uuid().primaryKey().defaultRandom(),
    conversationId: uuid()
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderUserId: uuid().references(() => users.id, { onDelete: 'restrict' }),
    senderClubId: uuid().references(() => clubs.id, { onDelete: 'cascade' }),
    clientMessageId: text(),
    body: text().notNull(),
    kind: messageKind().notNull().default('text'),
    broadcastId: uuid().references(() => messageBroadcasts.id, { onDelete: 'set null' }),
    /** Removed by an admin after a report (Q-38): hidden from participants, kept for review. */
    removedAt: timestamp({ withTimezone: true }),
    removedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('messages_client_id_uq').on(t.senderUserId, t.clientMessageId),
    index('messages_history_idx').on(t.conversationId, t.createdAt.desc(), t.id.desc()),
    check('messages_body_ck', sql`char_length(${t.body}) BETWEEN 1 AND 4000`),
  ],
);
