import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { activities } from './activities.js';
import { bookings } from './bookings.js';
import { clubs } from './clubs.js';
import { contentStatus, membershipStatus, postVisibility } from './enums.js';
import { users } from './identity.js';
import { media } from './media.js';

/** Club community memberships (BR-COM-6). One live (`pending` or `active`) row per club and person. */
export const clubMemberships = pgTable(
  'club_memberships',
  {
    id: uuid().primaryKey().defaultRandom(),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: membershipStatus().notNull(),
    decidedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('club_memberships_live_uq').on(t.clubId, t.userId).where(sql`${t.status} IN ('pending', 'active')`),
    index('club_memberships_club_idx').on(t.clubId, t.status, t.createdAt),
    index('club_memberships_user_idx').on(t.userId, t.status),
  ],
);

/**
 * Posts (BR-COM-1..4). A post made as a club (`acting_club_id`) always sits in that club's
 * community (`community_club_id` = the same club). `members` visibility needs a community.
 */
export const posts = pgTable(
  'posts',
  {
    id: uuid().primaryKey().defaultRandom(),
    authorUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    actingClubId: uuid().references(() => clubs.id, { onDelete: 'cascade' }),
    communityClubId: uuid().references(() => clubs.id, { onDelete: 'cascade' }),
    body: text().notNull().default(''),
    visibility: postVisibility().notNull(),
    status: contentStatus().notNull().default('active'),
    pinnedAt: timestamp({ withTimezone: true }),
    editedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('posts_community_idx').on(t.communityClubId, t.pinnedAt.desc().nullsLast(), t.createdAt.desc()),
    index('posts_author_idx').on(t.authorUserId, t.createdAt.desc()),
    index('posts_created_idx').on(t.createdAt.desc(), t.id.desc()),
    check('posts_members_ck', sql`${t.visibility} <> 'members' OR ${t.communityClubId} IS NOT NULL`),
    check('posts_acting_ck', sql`${t.actingClubId} IS NULL OR ${t.actingClubId} = ${t.communityClubId}`),
    check('posts_body_ck', sql`char_length(${t.body}) <= 5000`),
  ],
);

/** Media of a post, in order. A media item belongs to at most one post. */
export const postMedia = pgTable(
  'post_media',
  {
    postId: uuid()
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    mediaId: uuid()
      .notNull()
      .references(() => media.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.mediaId] }), uniqueIndex('post_media_media_uq').on(t.mediaId)],
);

export const postLikes = pgTable(
  'post_likes',
  {
    postId: uuid()
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] }), index('post_likes_user_idx').on(t.userId)],
);

/** Comments (BR-COM-7). Club accounts comment as a club they moderate (`acting_club_id`). */
export const postComments = pgTable(
  'post_comments',
  {
    id: uuid().primaryKey().defaultRandom(),
    postId: uuid()
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    authorUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    actingClubId: uuid().references(() => clubs.id, { onDelete: 'cascade' }),
    body: text().notNull(),
    status: contentStatus().notNull().default('active'),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('post_comments_post_idx').on(t.postId, t.createdAt, t.id),
    index('post_comments_author_idx').on(t.authorUserId),
    check('post_comments_body_ck', sql`char_length(${t.body}) BETWEEN 1 AND 2000`),
  ],
);

/** Stories (BR-COM-5): one image or video, gone 24 hours after creation (Q-43). */
export const stories = pgTable(
  'stories',
  {
    id: uuid().primaryKey().defaultRandom(),
    authorUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    actingClubId: uuid().references(() => clubs.id, { onDelete: 'cascade' }),
    mediaId: uuid()
      .notNull()
      .references(() => media.id, { onDelete: 'cascade' }),
    caption: text(),
    status: contentStatus().notNull().default('active'),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('stories_media_uq').on(t.mediaId),
    index('stories_author_idx').on(t.authorUserId, t.expiresAt),
    index('stories_club_idx').on(t.actingClubId, t.expiresAt),
    index('stories_expiry_idx').on(t.expiresAt),
    check('stories_caption_ck', sql`${t.caption} IS NULL OR char_length(${t.caption}) <= 200`),
  ],
);

/**
 * Reviews (BR-REV-1..3): one per approved booking of an ended session, final once posted (Q-14).
 * Kept when the author is anonymized (Q-09).
 */
export const reviews = pgTable(
  'reviews',
  {
    id: uuid().primaryKey().defaultRandom(),
    bookingId: uuid()
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    activityId: uuid()
      .notNull()
      .references(() => activities.id, { onDelete: 'cascade' }),
    authorUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    rating: smallint().notNull(),
    body: text(),
    status: contentStatus().notNull().default('active'),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('reviews_booking_uq').on(t.bookingId),
    index('reviews_club_idx').on(t.clubId, t.status, t.createdAt.desc(), t.id.desc()),
    index('reviews_author_idx').on(t.authorUserId, t.createdAt.desc()),
    check('reviews_rating_ck', sql`${t.rating} BETWEEN 1 AND 5`),
    check('reviews_body_ck', sql`${t.body} IS NULL OR char_length(${t.body}) <= 2000`),
  ],
);

/** The club's one reply to a review (BR-REV-2). `author_user_id` is for the club's records only. */
export const reviewReplies = pgTable(
  'review_replies',
  {
    reviewId: uuid()
      .primaryKey()
      .references(() => reviews.id, { onDelete: 'cascade' }),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    authorUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    body: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    editedAt: timestamp({ withTimezone: true }),
  },
  (t) => [check('review_replies_body_ck', sql`char_length(${t.body}) BETWEEN 1 AND 2000`)],
);
