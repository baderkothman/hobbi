import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { activitySessions } from './activities.js';
import { devicePlatform, notificationType } from './enums.js';
import { users } from './identity.js';

/**
 * In-app notifications (BR-NTF-*). Written in the same transaction as the business change; push
 * delivery follows through the outbox. `data` holds entity ids only; `title` and `body` are short
 * display text, never phone numbers or email addresses (BR-NTF-5).
 */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid().primaryKey().defaultRandom(),
    recipientUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: notificationType().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    data: jsonb().$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
    readAt: timestamp({ withTimezone: true }),
    /** Set once Expo accepted its push: a retried delivery never pushes it again. */
    pushedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('notifications_recipient_idx').on(t.recipientUserId, t.createdAt, t.id),
    index('notifications_unread_idx').on(t.recipientUserId).where(sql`${t.readAt} IS NULL`),
  ],
);

/** Expo push tokens (Q-11). A token belongs to one account at a time; registering it again moves it. */
export const pushDevices = pgTable(
  'push_devices',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expoPushToken: text().notNull().unique(),
    platform: devicePlatform().notNull(),
    /** Set when Expo reports `DeviceNotRegistered` (BR-NTF-4); cleared when the app registers again. */
    disabledAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('push_devices_user_idx').on(t.userId).where(sql`${t.disabledAt} IS NULL`)],
);

/** Staff messages to a session's approved participants (BR-ATT-3), delivered as notifications. */
export const sessionAnnouncements = pgTable(
  'session_announcements',
  {
    id: uuid().primaryKey().defaultRandom(),
    sessionId: uuid()
      .notNull()
      .references(() => activitySessions.id, { onDelete: 'restrict' }),
    authorUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    message: text().notNull(),
    recipientCount: integer().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('session_announcements_session_idx').on(t.sessionId, t.createdAt),
    check('session_announcements_message_ck', sql`char_length(${t.message}) BETWEEN 1 AND 500`),
  ],
);

/**
 * Exactly-once keys for notifications that a sweep produces (BR-NTF-3): inserted with
 * `ON CONFLICT DO NOTHING` in the same transaction as the notification, e.g. `reminder:24h:<bookingId>`.
 */
export const notificationKeys = pgTable('notification_keys', {
  key: text().primaryKey(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
