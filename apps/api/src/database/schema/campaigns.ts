import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { activities, activitySessions } from './activities.js';
import { clubs } from './clubs.js';
import { campaignAudience, campaignStatus, campaignType } from './enums.js';
import { users } from './identity.js';
import { notifications } from './notifications.js';

/** Campaigns (BR-CMP-1..4): push and in-app notifications from a club to an audience (Q-16). */
export const campaigns = pgTable(
  'campaigns',
  {
    id: uuid().primaryKey().defaultRandom(),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    type: campaignType().notNull(),
    audience: campaignAudience().notNull(),
    sessionId: uuid().references(() => activitySessions.id, { onDelete: 'set null' }),
    activityId: uuid().references(() => activities.id, { onDelete: 'set null' }),
    title: text().notNull(),
    body: text().notNull(),
    status: campaignStatus().notNull().default('draft'),
    scheduledAt: timestamp({ withTimezone: true }),
    sentAt: timestamp({ withTimezone: true }),
    recipientCount: integer().notNull().default(0),
    failureReason: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('campaigns_club_idx').on(t.clubId, t.createdAt.desc(), t.id.desc()),
    index('campaigns_due_idx').on(t.scheduledAt).where(sql`${t.status} = 'scheduled'`),
    index('campaigns_status_idx').on(t.status, t.createdAt.desc()),
    check('campaigns_title_ck', sql`char_length(${t.title}) BETWEEN 1 AND 80`),
    check('campaigns_body_ck', sql`char_length(${t.body}) BETWEEN 1 AND 500`),
  ],
);

/**
 * One row per campaign and recipient: the fan-out is idempotent on this primary key. The
 * notification link is cleared when the person dismisses the notification or is anonymized.
 */
export const campaignDeliveries = pgTable(
  'campaign_deliveries',
  {
    campaignId: uuid()
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    notificationId: uuid().references(() => notifications.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.userId] }), index('campaign_deliveries_user_idx').on(t.userId)],
);
