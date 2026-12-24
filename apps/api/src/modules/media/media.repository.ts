import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { DRIZZLE, type Database, type DbExecutor } from '../../database/database.module.js';
import { visiblePost, visibleStory } from '../community/visibility.js';
import { activities, clubs, clubVerificationDocuments, clubVerificationRequests, media, moderationCases, userProfiles } from '../../database/schema/index.js';

export type MediaRow = typeof media.$inferSelect;
export type MediaStatus = MediaRow['status'];

/** SQL: the owner of the `media` row is suspended (its club for club media, else its uploader). */
function ownerSuspended() {
  return sql`(CASE WHEN ${media.ownerClubId} IS NOT NULL
    THEN EXISTS (SELECT 1 FROM clubs oc WHERE oc.id = ${media.ownerClubId} AND oc.status = 'suspended')
    ELSE EXISTS (SELECT 1 FROM users ou WHERE ou.id = ${media.ownerUserId} AND ou.status = 'suspended') END)`;
}

@Injectable()
export class MediaRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async insert(row: typeof media.$inferInsert): Promise<MediaRow> {
    const [created] = await this.db.insert(media).values(row).returning();
    return created!;
  }

  async findById(id: string): Promise<MediaRow | null> {
    const [row] = await this.db.select().from(media).where(eq(media.id, id)).limit(1);
    return row ?? null;
  }

  /** Approved media whose owner is not suspended (BR-ACC-7, BR-CLB-9): a suspended person's or club's media is hidden. */
  async findApproved(ids: string[]): Promise<MediaRow[]> {
    return this.db
      .select()
      .from(media)
      .where(and(inArray(media.id, ids), eq(media.status, 'approved'), sql`NOT ${ownerSuspended()}`));
  }

  /** Post or story media: visible while a post or story using it is visible to `viewer` (M9). */
  async visibleThroughContent(id: string, viewer: string | null): Promise<boolean> {
    const { rows } = await this.db.execute(sql`
      SELECT 1 FROM post_media pm JOIN posts p ON p.id = pm.post_id WHERE pm.media_id = ${id}::uuid AND ${visiblePost('p', viewer)}
      UNION ALL
      SELECT 1 FROM stories s WHERE s.media_id = ${id}::uuid AND ${visibleStory('s', viewer)}
      LIMIT 1`);
    return rows.length > 0;
  }

  /** True when the media's owner (its club, or the person for personal media) is suspended. */
  async ownerIsSuspended(id: string): Promise<boolean> {
    const rows = await this.db.select({ id: media.id }).from(media).where(and(eq(media.id, id), ownerSuspended()));
    return rows.length > 0;
  }

  /** Status of the latest appeal for each media id. */
  async appealStatuses(ids: readonly string[]): Promise<Map<string, MediaRow['status'] | string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .select({ mediaId: moderationCases.mediaId, status: moderationCases.status })
      .from(moderationCases)
      .where(and(inArray(moderationCases.mediaId, [...ids]), eq(moderationCases.kind, 'appeal')))
      .orderBy(desc(moderationCases.createdAt));
    const map = new Map<string, string>();
    for (const row of rows) if (!map.has(row.mediaId)) map.set(row.mediaId, row.status);
    return map;
  }

  /**
   * `awaiting_upload` → `uploaded`: the one request that wins this claim validates the upload;
   * concurrent completions (a double tap, a retry) see `uploaded` and do nothing.
   */
  async claimForValidation(id: string): Promise<boolean> {
    const rows = await this.db
      .update(media)
      .set({ status: 'uploaded', updatedAt: sql`now()` })
      .where(and(eq(media.id, id), eq(media.status, 'awaiting_upload')))
      .returning({ id: media.id });
    return rows.length > 0;
  }

  /** Gives a claim back (nothing uploaded yet, or an unexpected error) so the client can retry. */
  async releaseClaim(id: string): Promise<void> {
    await this.db
      .update(media)
      .set({ status: 'awaiting_upload', updatedAt: sql`now()` })
      .where(and(eq(media.id, id), eq(media.status, 'uploaded')));
  }

  /**
   * `uploaded` → `pending_moderation` with the measured metadata, and the initial
   * moderation case, in one transaction. `null` when another request completed it first.
   */
  async markValidated(
    id: string,
    measured: { width: number | null; height: number | null; durationMs: number | null; sizeBytes: number },
    moderate: boolean,
  ): Promise<MediaRow | null> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(media)
        .set({
          ...measured,
          // Private purposes (verification documents) skip public moderation (BR-MED-4).
          status: moderate ? 'pending_moderation' : 'approved',
          uploadedAt: sql`now()`,
          updatedAt: sql`now()`,
        })
        .where(and(eq(media.id, id), eq(media.status, 'uploaded')))
        .returning();
      if (!row) return null;
      if (moderate) await tx.insert(moderationCases).values({ mediaId: id, kind: 'initial' });
      return row;
    });
  }

  /** `uploaded` → `failed`. Returns the storage key to delete, or null if the state had moved on. */
  async markFailed(id: string, reason: string): Promise<string | null> {
    const [row] = await this.db
      .update(media)
      .set({ status: 'failed', failureReason: reason, updatedAt: sql`now()` })
      .where(and(eq(media.id, id), eq(media.status, 'uploaded')))
      .returning({ key: media.storageKey });
    return row?.key ?? null;
  }

  /** True when the media is a document of a verification request still under review. */
  async inOpenVerification(id: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: clubVerificationDocuments.mediaId })
      .from(clubVerificationDocuments)
      .innerJoin(clubVerificationRequests, eq(clubVerificationRequests.id, clubVerificationDocuments.requestId))
      .where(and(eq(clubVerificationDocuments.mediaId, id), inArray(clubVerificationRequests.status, ['submitted', 'needs_info'])))
      .limit(1);
    return rows.length > 0;
  }

  /**
   * Soft-deletes media (authorization is the caller's job) and detaches it wherever it is used:
   * avatars and club logos and covers. Returns the storage key, or null if already deleted.
   */
  async markDeleted(id: string): Promise<string | null> {
    return this.db.transaction((tx) => this.markDeletedIn(tx, id));
  }

  /** `markDeleted` inside the caller's transaction (an admin removal with its audit record). */
  async markDeletedIn(tx: DbExecutor, id: string): Promise<string | null> {
    {
      const [row] = await tx
        .update(media)
        .set({ status: 'deleted', deletedAt: sql`now()`, updatedAt: sql`now()` })
        .where(and(eq(media.id, id), sql`${media.status} <> 'deleted'`))
        .returning({ key: media.storageKey });
      if (!row) return null;
      await tx.update(userProfiles).set({ avatarMediaId: null }).where(eq(userProfiles.avatarMediaId, id));
      await tx.update(clubs).set({ logoMediaId: null }).where(eq(clubs.logoMediaId, id));
      await tx.update(clubs).set({ coverMediaId: null }).where(eq(clubs.coverMediaId, id));
      await tx.update(activities).set({ coverMediaId: null }).where(eq(activities.coverMediaId, id));
      return row.key;
    }
  }

  /** `rejected` → `pending_moderation` with an appeal case (BR-MED-6). `false` if not allowed. */
  async openAppeal(id: string, statement: string, executor: DbExecutor = this.db): Promise<boolean> {
    const [row] = await executor
      .update(media)
      .set({ status: 'pending_moderation', updatedAt: sql`now()` })
      .where(and(eq(media.id, id), eq(media.status, 'rejected')))
      .returning({ id: media.id });
    if (!row) return false;
    await executor.insert(moderationCases).values({ mediaId: id, kind: 'appeal', appealStatement: statement });
    return true;
  }

  async transaction<T>(work: (tx: DbExecutor) => Promise<T>): Promise<T> {
    return this.db.transaction(work);
  }

  /**
   * Uploads never completed (`awaiting_upload` an hour after the URL expired) and validations that
   * died mid-way (`uploaded` for over an hour) become `failed`. Returns keys to delete.
   */
  async expireStaleUploads(): Promise<string[]> {
    const rows = await this.db
      .update(media)
      .set({ status: 'failed', failureReason: 'Upload was not completed in time', updatedAt: sql`now()` })
      .where(
        or(
          and(eq(media.status, 'awaiting_upload'), lt(media.uploadExpiresAt, sql`now() - interval '1 hour'`)),
          and(eq(media.status, 'uploaded'), lt(media.updatedAt, sql`now() - interval '1 hour'`)),
        ),
      )
      .returning({ key: media.storageKey });
    return rows.map((row) => row.key);
  }

  /** Rejected media past its appeal window is deleted (BR-MED lifecycle). Returns keys to delete. */
  async purgeRejected(appealWindowDays: number): Promise<string[]> {
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .update(media)
        .set({ status: 'deleted', deletedAt: sql`now()`, updatedAt: sql`now()` })
        .where(
          and(eq(media.status, 'rejected'), lt(media.moderatedAt, sql`now() - make_interval(days => ${appealWindowDays})`)),
        )
        .returning({ id: media.id, key: media.storageKey });
      if (rows.length > 0) {
        await tx
          .update(userProfiles)
          .set({ avatarMediaId: null })
          .where(inArray(userProfiles.avatarMediaId, rows.map((row) => row.id)));
      }
      return rows.map((row) => row.key);
    });
  }
}
