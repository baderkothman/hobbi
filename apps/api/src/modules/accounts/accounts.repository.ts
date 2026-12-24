import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, sql, or } from 'drizzle-orm';
import type { CategoryView } from '@hobbi/validation';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { isUniqueViolation } from '../../database/errors.js';
import {
  authEmailTokens,
  authRefreshTokenFamilies,
  authRefreshTokens,
  authSessions,
  categories,
  clubManagerInvitations,
  clubStaff,
  clubs,
  media,
  userInterests,
  userProfiles,
  users, notifications, pushDevices, userFollows, clubFollows, userBlocks } from '../../database/schema/index.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { SeatLedger } from '../bookings/seat-ledger.js';
import { ANONYMIZED_EMAIL_DOMAIN } from './anonymized-email.js';

export interface AccountRow {
  id: string;
  email: string;
  accountType: 'explorer' | 'club' | 'admin';
  status: 'active' | 'suspended' | 'pending_deletion' | 'deleted';
  deletionRequestedAt: Date | null;
  avatarMediaId: string | null;
  createdAt: Date;
  displayName: string;
  username: string | null;
  bio: string | null;
  phone: string | null;
  dateOfBirth: string | null;
  city: string | null;
  lat: string | null;
  lng: string | null;
}

export interface ProfilePatch {
  displayName?: string;
  username?: string | null;
  bio?: string | null;
  phone?: string | null;
  city?: string | null;
  location?: { lat: number; lng: number } | null;
  avatarMediaId?: string | null;
}

/** Accounts per sweep; the next run picks up the rest. */
const ANONYMIZE_BATCH = 100;

@Injectable()
export class AccountsRepository {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly ledger: SeatLedger,
  ) {}

  async findAccount(userId: string): Promise<AccountRow | null> {
    const [row] = await this.db
      .select({
        id: users.id,
        email: users.email,
        accountType: users.accountType,
        status: users.status,
        deletionRequestedAt: users.deletionRequestedAt,
        avatarMediaId: userProfiles.avatarMediaId,
        createdAt: users.createdAt,
        displayName: userProfiles.displayName,
        username: userProfiles.username,
        bio: userProfiles.bio,
        phone: userProfiles.phone,
        dateOfBirth: userProfiles.dateOfBirth,
        city: userProfiles.city,
        lat: userProfiles.lat,
        lng: userProfiles.lng,
      })
      .from(users)
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.id, userId))
      .limit(1);
    return row ?? null;
  }

  async listInterests(userId: string): Promise<CategoryView[]> {
    return this.db
      .select({
        id: categories.id,
        slug: categories.slug,
        name: categories.name,
        parentId: categories.parentId,
        sortOrder: categories.sortOrder,
      })
      .from(userInterests)
      .innerJoin(categories, eq(categories.id, userInterests.categoryId))
      .where(and(eq(userInterests.userId, userId), eq(categories.active, true)))
      .orderBy(asc(categories.sortOrder), asc(categories.name));
  }

  /** 409 `USERNAME_TAKEN` when another account holds the handle (case-insensitive). */
  async updateProfile(userId: string, patch: ProfilePatch): Promise<void> {
    const set: Partial<typeof userProfiles.$inferInsert> = {};
    if (patch.displayName !== undefined) set.displayName = patch.displayName;
    if (patch.username !== undefined) set.username = patch.username;
    if (patch.bio !== undefined) set.bio = patch.bio;
    if (patch.phone !== undefined) set.phone = patch.phone;
    if (patch.city !== undefined) set.city = patch.city;
    if (patch.avatarMediaId !== undefined) set.avatarMediaId = patch.avatarMediaId;
    if (patch.location !== undefined) {
      set.lat = patch.location === null ? null : patch.location.lat.toFixed(6);
      set.lng = patch.location === null ? null : patch.location.lng.toFixed(6);
    }
    try {
      await this.db
        .update(userProfiles)
        .set({ ...set, updatedAt: sql`now()` })
        .where(eq(userProfiles.userId, userId));
    } catch (error) {
      if (isUniqueViolation(error, 'user_profiles_username_lower_uq')) {
        throw ProblemException.conflict('USERNAME_TAKEN', 'Username taken', 'Another account already uses this username.');
      }
      throw error;
    }
  }

  /** Serialized per user (row lock), so overlapping replaces (a double tap) cannot collide. */
  async replaceInterests(userId: string, categoryIds: readonly string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT 1 FROM ${users} WHERE ${users.id} = ${userId} FOR UPDATE`);
      await tx.delete(userInterests).where(eq(userInterests.userId, userId));
      if (categoryIds.length > 0) {
        await tx.insert(userInterests).values(categoryIds.map((categoryId) => ({ userId, categoryId })));
      }
    });
  }

  /** Clubs (not deleted) the account owns. */
  async ownedClubCount(userId: string): Promise<number> {
    const rows = await this.db
      .select({ id: clubs.id })
      .from(clubStaff)
      .innerJoin(clubs, eq(clubs.id, clubStaff.clubId))
      .where(and(eq(clubStaff.userId, userId), eq(clubStaff.role, 'owner'), sql`${clubs.deletedAt} IS NULL`));
    return rows.length;
  }

  /** `active` → `pending_deletion`. Returns the request time, or null when the account was not active. */
  async markPendingDeletion(userId: string): Promise<Date | null> {
    const [row] = await this.db
      .update(users)
      .set({ status: 'pending_deletion', deletionRequestedAt: sql`now()`, updatedAt: sql`now()` })
      .where(and(eq(users.id, userId), eq(users.status, 'active')))
      .returning({ requestedAt: users.deletionRequestedAt });
    return row?.requestedAt ?? null;
  }

  /** `pending_deletion` → `active`. Idempotent. */
  async cancelDeletion(userId: string): Promise<void> {
    await this.db
      .update(users)
      .set({ status: 'active', deletionRequestedAt: null, updatedAt: sql`now()` })
      .where(and(eq(users.id, userId), eq(users.status, 'pending_deletion')));
  }

  /**
   * Anonymizes accounts whose grace period has ended (DATABASE_DESIGN §7). The user row stays so
   * retained records keep resolving; personal data is removed and every credential is deleted
   * explicitly, because foreign-key cascades never fire for a row that is kept. Claims rows with
   * `FOR UPDATE SKIP LOCKED`, so concurrent sweeps (several instances) never process one twice.
   */
  async anonymizeDue(graceDays: number): Promise<{ ids: string[]; storageKeys: string[] }> {
    return this.db.transaction(async (tx) => {
      // The FROM subquery claims rows (SKIP LOCKED) and keeps each old email for invitation cleanup.
      const claimed = await tx.execute<{ id: string; old_email: string }>(sql`
        UPDATE ${users} AS u
        SET status = 'deleted',
            email = 'deleted+' || u.id::text || ${'@' + ANONYMIZED_EMAIL_DOMAIN},
            password_hash = NULL,
            deleted_at = now(),
            updated_at = now()
        FROM (
          SELECT id, email AS old_email FROM ${users}
          WHERE status = 'pending_deletion'
            AND deletion_requested_at <= now() - make_interval(days => ${graceDays})
            -- Q-24 backstop: never anonymize a club owner (a club registered after the request).
            AND NOT EXISTS (SELECT 1 FROM club_staff cs WHERE cs.user_id = users.id AND cs.role = 'owner')
          ORDER BY deletion_requested_at
          LIMIT ${ANONYMIZE_BATCH}
          FOR UPDATE SKIP LOCKED
        ) AS due
        WHERE u.id = due.id
        RETURNING u.id AS id, due.old_email AS old_email`);
      const ids = claimed.rows.map((row) => row.id);
      if (ids.length === 0) return { ids, storageKeys: [] };

      // Their future bookings and open waitlist entries end, releasing seats; past bookings stay as history.
      for (const id of ids) await this.ledger.withdrawUser(tx, id);
      // After the withdrawal (which notifies clubs and the next in line, never the deleted user).
      await tx.delete(notifications).where(inArray(notifications.recipientUserId, ids));
      await tx.delete(pushDevices).where(inArray(pushDevices.userId, ids));
      // The social graph goes in both directions (DATABASE_DESIGN §7); reports stay, filed by or about them.
      await tx.delete(userFollows).where(or(inArray(userFollows.followerId, ids), inArray(userFollows.followeeId, ids)));
      await tx.delete(clubFollows).where(inArray(clubFollows.userId, ids));
      await tx.delete(userBlocks).where(or(inArray(userBlocks.blockerId, ids), inArray(userBlocks.blockedId, ids)));
      // Community (M9, Q-09, Q-41): their personal posts (with likes, comments and post media rows),
      // comments, likes, stories and memberships go. Content made as a club belongs to the club and stays.
      const idList = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
      await tx.execute(sql`DELETE FROM posts WHERE author_user_id IN (${idList}) AND acting_club_id IS NULL`);
      await tx.execute(sql`DELETE FROM post_comments WHERE author_user_id IN (${idList}) AND acting_club_id IS NULL`);
      await tx.execute(sql`DELETE FROM post_likes WHERE user_id IN (${idList})`);
      await tx.execute(sql`DELETE FROM stories WHERE author_user_id IN (${idList}) AND acting_club_id IS NULL`);
      await tx.execute(sql`DELETE FROM club_memberships WHERE user_id IN (${idList})`);
      // Campaign delivery rows link a person to the campaigns they received; counts stay on the campaign (Q-57).
      await tx.execute(sql`DELETE FROM campaign_deliveries WHERE user_id IN (${idList})`);

      await tx
        .update(userProfiles)
        .set({
          displayName: 'Deleted user',
          username: null,
          dateOfBirth: null,
          phone: null,
          bio: null,
          avatarMediaId: null,
          city: null,
          lat: null,
          lng: null,
          updatedAt: sql`now()`,
        })
        .where(inArray(userProfiles.userId, ids));
      await tx.delete(userInterests).where(inArray(userInterests.userId, ids));
      await tx.delete(authSessions).where(inArray(authSessions.userId, ids));
      await tx.delete(authRefreshTokens).where(inArray(authRefreshTokens.userId, ids));
      await tx.delete(authRefreshTokenFamilies).where(inArray(authRefreshTokenFamilies.userId, ids));
      await tx.delete(authEmailTokens).where(inArray(authEmailTokens.userId, ids));
      // Manager seats end; owners cannot reach this point (Q-24: deletion is refused while owning a club).
      await tx.delete(clubStaff).where(and(inArray(clubStaff.userId, ids), eq(clubStaff.role, 'manager')));
      await tx
        .update(clubManagerInvitations)
        .set({ status: 'revoked', decidedAt: sql`now()` })
        .where(
          and(
            eq(clubManagerInvitations.status, 'pending'),
            inArray(sql`lower(${clubManagerInvitations.email})`, claimed.rows.map((row) => row.old_email.toLowerCase())),
          ),
        );
      // The user's uploads go too; their objects are deleted after this transaction commits.
      const removed = await tx
        .update(media)
        .set({ status: 'deleted', deletedAt: sql`now()`, updatedAt: sql`now()` })
        // Club-owned media (logo, cover, verification documents) belongs to the club, not the uploader.
        .where(and(inArray(media.ownerUserId, ids), sql`${media.ownerClubId} IS NULL`, sql`${media.status} <> 'deleted'`))
        .returning({ key: media.storageKey });
      return { ids, storageKeys: removed.map((row) => row.key) };
    });
  }
}
