import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import {
  clubPermission,
  clubStatus,
  invitationStatus,
  membershipMode,
  staffRole,
  subscriptionStatus,
  verificationDocumentType,
  verificationRequestStatus,
  verificationStatus,
} from './enums.js';
import { users } from './identity.js';
import { media } from './media.js';
import { tsvector } from './column-types.js';

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
};

/** An organization that club accounts act on behalf of (Q-01). DATABASE_DESIGN §2.1. */
export const clubs = pgTable(
  'clubs',
  {
    id: uuid().primaryKey().defaultRandom(),
    slug: text().notNull(),
    name: text().notNull(),
    description: text(),
    status: clubStatus().notNull().default('active'),
    /** Denormalized from verification requests; written in the same transaction (DATABASE_DESIGN §6). */
    verificationStatus: verificationStatus().notNull().default('unverified'),
    contactEmail: text(),
    contactPhone: text(),
    website: text(),
    logoMediaId: uuid().references((): AnyPgColumn => media.id, { onDelete: 'set null' }),
    coverMediaId: uuid().references((): AnyPgColumn => media.id, { onDelete: 'set null' }),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    suspendedAt: timestamp({ withTimezone: true }),
    deletedAt: timestamp({ withTimezone: true }),
    searchVector: tsvector().generatedAlwaysAs(
      sql`to_tsvector('simple'::regconfig, coalesce("name", '') || ' ' || coalesce("description", ''))`,
    ),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('clubs_slug_uq').on(t.slug),
    index('clubs_search_idx').using('gin', t.searchVector),
    index('clubs_status_idx').on(t.status, t.verificationStatus),
    check('clubs_slug_ck', sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  ],
);

export const clubSettings = pgTable('club_settings', {
  clubId: uuid()
    .primaryKey()
    .references(() => clubs.id, { onDelete: 'cascade' }),
  membershipMode: membershipMode().notNull().default('approval'),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Owner and managers (Q-18). Permissions are read fresh on every request, never cached on a session. */
export const clubStaff = pgTable(
  'club_staff',
  {
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: staffRole().notNull(),
    permissions: clubPermission().array().notNull().default(sql`'{}'`),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.clubId, t.userId] }),
    uniqueIndex('club_staff_one_owner_uq').on(t.clubId).where(sql`${t.role} = 'owner'`),
    index('club_staff_user_idx').on(t.userId),
  ],
);

export const clubManagerInvitations = pgTable(
  'club_manager_invitations',
  {
    id: uuid().primaryKey().defaultRandom(),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    permissions: clubPermission().array().notNull().default(sql`'{}'`),
    /** SHA-256 of the emailed token; the token itself is never stored. */
    tokenHash: text().notNull(),
    status: invitationStatus().notNull().default('pending'),
    invitedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    acceptedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('club_invitations_token_uq').on(t.tokenHash),
    uniqueIndex('club_invitations_one_pending_uq')
      .on(t.clubId, sql`lower(${t.email})`)
      .where(sql`${t.status} = 'pending'`),
    index('club_invitations_club_idx').on(t.clubId, t.status),
  ],
);

export const clubLocations = pgTable(
  'club_locations',
  {
    id: uuid().primaryKey().defaultRandom(),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    addressLine1: text().notNull(),
    addressLine2: text(),
    city: text().notNull(),
    region: text(),
    postalCode: text(),
    countryCode: text().notNull(),
    lat: numeric({ precision: 9, scale: 6 }).notNull(),
    lng: numeric({ precision: 9, scale: 6 }).notNull(),
    archivedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('club_locations_club_idx').on(t.clubId).where(sql`${t.archivedAt} IS NULL`),
    index('club_locations_geo_idx').on(t.lat, t.lng),
    check('club_locations_country_ck', sql`${t.countryCode} ~ '^[A-Z]{2}$'`),
    check('club_locations_lat_ck', sql`${t.lat} BETWEEN -90 AND 90`),
    check('club_locations_lng_ck', sql`${t.lng} BETWEEN -180 AND 180`),
  ],
);

/** Status only until a billing provider is chosen (Q-07); changed by admins, audit-logged. */
export const clubSubscriptions = pgTable('club_subscriptions', {
  clubId: uuid()
    .primaryKey()
    .references(() => clubs.id, { onDelete: 'cascade' }),
  status: subscriptionStatus().notNull().default('inactive'),
  currentPeriodEnd: timestamp({ withTimezone: true }),
  cancelAtPeriodEnd: boolean().notNull().default(false),
  provider: text(),
  providerRef: text(),
  updatedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const clubVerificationRequests = pgTable(
  'club_verification_requests',
  {
    id: uuid().primaryKey().defaultRandom(),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    status: verificationRequestStatus().notNull().default('submitted'),
    notes: text(),
    responseNote: text(),
    infoRequestNote: text(),
    decisionNote: text(),
    submittedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    submittedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp({ withTimezone: true }),
    reviewedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex('club_verification_one_open_uq').on(t.clubId).where(sql`${t.status} IN ('submitted', 'needs_info')`),
    index('club_verification_queue_idx').on(t.status, t.submittedAt, t.id),
  ],
);

export const clubVerificationDocuments = pgTable(
  'club_verification_documents',
  {
    requestId: uuid()
      .notNull()
      .references(() => clubVerificationRequests.id, { onDelete: 'cascade' }),
    mediaId: uuid()
      .notNull()
      .references(() => media.id, { onDelete: 'restrict' }),
    type: verificationDocumentType().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.requestId, t.mediaId] })],
);
