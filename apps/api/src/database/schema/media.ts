import { sql } from 'drizzle-orm';
import { bigint, index, integer, pgTable, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { caseKind, caseStatus, mediaKind, mediaPurpose, mediaStatus } from './enums.js';
import { users } from './identity.js';
import { clubs } from './clubs.js';

/**
 * Uploaded files (D-007). Objects live in a private bucket under a server-generated key and are
 * only ever reached through short-lived presigned URLs after a policy check (BR-MED-5).
 */
export const media = pgTable(
  'media',
  {
    id: uuid().primaryKey().defaultRandom(),
    ownerUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    /** Set for club-owned media (logo, cover, verification documents). */
    ownerClubId: uuid().references((): AnyPgColumn => clubs.id, { onDelete: 'restrict' }),
    purpose: mediaPurpose().notNull(),
    kind: mediaKind().notNull(),
    contentType: text().notNull(),
    /** Declared at initiation; verified against the stored object on completion. */
    sizeBytes: bigint({ mode: 'number' }).notNull(),
    width: integer(),
    height: integer(),
    durationMs: integer(),
    storageKey: text().notNull(),
    status: mediaStatus().notNull().default('awaiting_upload'),
    failureReason: text(),
    uploadExpiresAt: timestamp({ withTimezone: true }).notNull(),
    uploadedAt: timestamp({ withTimezone: true }),
    moderatedAt: timestamp({ withTimezone: true }),
    deletedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('media_storage_key_uq').on(t.storageKey),
    index('media_owner_idx').on(t.ownerUserId, t.createdAt),
    index('media_status_idx').on(t.status, t.createdAt),
    index('media_owner_club_idx').on(t.ownerClubId).where(sql`${t.ownerClubId} IS NOT NULL`),
  ],
);

/** The moderation queue: one initial case per upload, and at most one appeal (BR-MED-3, BR-MED-6). */
export const moderationCases = pgTable(
  'moderation_cases',
  {
    id: uuid().primaryKey().defaultRandom(),
    mediaId: uuid()
      .notNull()
      .references(() => media.id, { onDelete: 'cascade' }),
    kind: caseKind().notNull(),
    status: caseStatus().notNull().default('open'),
    appealStatement: text(),
    escalationNote: text(),
    decisionReason: text(),
    decidedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    escalatedAt: timestamp({ withTimezone: true }),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('moderation_cases_queue_idx').on(t.status, t.createdAt, t.id),
    uniqueIndex('moderation_cases_one_open_uq').on(t.mediaId).where(sql`${t.status} IN ('open', 'escalated')`),
    uniqueIndex('moderation_cases_one_appeal_uq').on(t.mediaId).where(sql`${t.kind} = 'appeal'`),
  ],
);
