import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { tsvector } from './column-types.js';
import { media } from './media.js';
import { accountType, emailTokenPurpose, userStatus } from './enums.js';

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
};

/** Sign-in identity. Personal profile data lives in `user_profiles` (DATABASE_DESIGN §2.1). */
export const users = pgTable(
  'users',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Stored lower-cased; uniqueness is case-insensitive (BR-ACC-3). */
    email: text().notNull(),
    /** scrypt, self-describing (`$scrypt$ln=…`). Never returned or logged. */
    passwordHash: text(),
    accountType: accountType().notNull(),
    status: userStatus().notNull().default('active'),
    emailVerifiedAt: timestamp({ withTimezone: true }),
    deletionRequestedAt: timestamp({ withTimezone: true }),
    suspendedAt: timestamp({ withTimezone: true }),
    deletedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('users_email_lower_uq').on(sql`lower(${t.email})`),
    check('users_email_lowercase_ck', sql`${t.email} = lower(${t.email})`),
  ],
);

export const userProfiles = pgTable(
  'user_profiles',
  {
    userId: uuid()
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    displayName: text().notNull(),
    username: text(),
    /** Required for explorer and club accounts (BR-ACC-2); null for admins. PII. */
    dateOfBirth: date({ mode: 'string' }),
    /** PII: disclosed to clubs only on approved bookings (BR-BKG-9). */
    phone: text(),
    bio: text(),
    /** Owner-uploaded media with purpose `avatar` (checked by the service). */
    avatarMediaId: uuid().references((): AnyPgColumn => media.id, { onDelete: 'set null' }),
    city: text(),
    lat: numeric({ precision: 9, scale: 6 }),
    lng: numeric({ precision: 9, scale: 6 }),
    /**
     * People search (M7): display name and username only, never email, phone or city. Username
     * separators are split so `alex.explores` is found by either word.
     */
    searchVector: tsvector().generatedAlwaysAs(
      sql`to_tsvector('simple'::regconfig, coalesce("display_name", '') || ' ' || coalesce("username", '') || ' ' || coalesce(translate("username", '._-', '   '), ''))`,
    ),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('user_profiles_username_lower_uq')
      .on(sql`lower(${t.username})`)
      .where(sql`${t.username} IS NOT NULL`),
    check('user_profiles_display_name_ck', sql`char_length(${t.displayName}) BETWEEN 1 AND 60`),
    index('user_profiles_search_idx').using('gin', t.searchVector),
  ],
);

/**
 * `@nestjs/authentication` SessionStore (D-002). `id` is the SHA-256 of the cookie token; the
 * token itself is never stored.
 */
export const authSessions = pgTable(
  'auth_sessions',
  {
    id: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    lastActiveAt: timestamp({ withTimezone: true }).notNull(),
    mfa: jsonb(),
    metadata: jsonb().$type<Record<string, unknown>>(),
  },
  (t) => [index('auth_sessions_user_idx').on(t.userId), index('auth_sessions_expires_idx').on(t.expiresAt)],
);

/** Refresh-token families: one per native sign-in. Revocation also covers tokens saved later. */
export const authRefreshTokenFamilies = pgTable(
  'auth_refresh_token_families',
  {
    familyId: text().primaryKey(),
    /** Null only when a family is revoked before any of its tokens is saved. */
    userId: uuid().references(() => users.id, { onDelete: 'cascade' }),
    /** Opaque handle exposed by `GET /v1/auth/sessions`, carried as the `sid` access-token claim. */
    sessionHandle: text(),
    userAgent: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp({ withTimezone: true }),
    familyExpiresAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index('auth_rtf_user_idx').on(t.userId),
    uniqueIndex('auth_rtf_session_handle_uq').on(t.sessionHandle).where(sql`${t.sessionHandle} IS NOT NULL`),
  ],
);

/** `@nestjs/authentication` RefreshTokenStore. `id` is the SHA-256 of the token. */
export const authRefreshTokens = pgTable(
  'auth_refresh_tokens',
  {
    id: text().primaryKey(),
    familyId: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    familyExpiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    claims: jsonb().$type<Record<string, unknown>>(),
  },
  (t) => [
    index('auth_refresh_tokens_family_idx').on(t.familyId),
    index('auth_refresh_tokens_user_idx').on(t.userId),
    index('auth_refresh_tokens_family_expires_idx').on(t.familyExpiresAt),
  ],
);

/** `@nestjs/authentication` EmailTokenStore: password-reset (and later email-verification) links. */
export const authEmailTokens = pgTable(
  'auth_email_tokens',
  {
    id: text().primaryKey(),
    purpose: emailTokenPurpose().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    fingerprint: text(),
    createdAt: timestamp({ withTimezone: true }).notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    index('auth_email_tokens_user_purpose_idx').on(t.userId, t.purpose),
    index('auth_email_tokens_expires_idx').on(t.expiresAt),
  ],
);
