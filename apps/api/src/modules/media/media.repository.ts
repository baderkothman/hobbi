import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { DRIZZLE, type Database, type DbExecutor } from '../../database/database.module.js';
import { media, moderationCases, userProfiles } from '../../database/schema/index.js';

export type MediaRow = typeof media.$inferSelect;
export type MediaStatus = MediaRow['status'];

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
   * `awaiting_upload` → `pending_moderation` with the measured metadata, and the initial
   * moderation case, in one transaction. `null` when another request completed it first.
   */
  async markValidated(
    id: string,
    measured: { width: number | null; height: number | null; durationMs: number | null; sizeBytes: number },
  ): Promise<MediaRow | null> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(media)
        .set({ ...measured, status: 'pending_moderation', uploadedAt: sql`now()`, updatedAt: sql`now()` })
        .where(and(eq(media.id, id), eq(media.status, 'awaiting_upload')))
        .returning();
      if (!row) return null;
      await tx.insert(moderationCases).values({ mediaId: id, kind: 'initial' });
      return row;
    });
  }

  /** `awaiting_upload` → `failed`. Returns the storage key to delete, or null if the state had moved on. */
  async markFailed(id: string, reason: string): Promise<string | null> {
    const [row] = await this.db
      .update(media)
      .set({ status: 'failed', failureReason: reason, updatedAt: sql`now()` })
      .where(and(eq(media.id, id), eq(media.status, 'awaiting_upload')))
      .returning({ key: media.storageKey });
    return row?.key ?? null;
  }

  /** Soft-deletes the owner's media and detaches it as an avatar. Returns the storage key, or null. */
  async markDeleted(id: string, ownerUserId: string): Promise<string | null> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(media)
        .set({ status: 'deleted', deletedAt: sql`now()`, updatedAt: sql`now()` })
        .where(and(eq(media.id, id), eq(media.ownerUserId, ownerUserId), sql`${media.status} <> 'deleted'`))
        .returning({ key: media.storageKey });
      if (!row) return null;
      await tx.update(userProfiles).set({ avatarMediaId: null }).where(eq(userProfiles.avatarMediaId, id));
      return row.key;
    });
  }

  /** `rejected` → `pending_moderation` with an appeal case (BR-MED-6). `false` if not allowed. */
  async openAppeal(id: string, ownerUserId: string, statement: string, executor: DbExecutor = this.db): Promise<boolean> {
    const [row] = await executor
      .update(media)
      .set({ status: 'pending_moderation', updatedAt: sql`now()` })
      .where(and(eq(media.id, id), eq(media.ownerUserId, ownerUserId), eq(media.status, 'rejected')))
      .returning({ id: media.id });
    if (!row) return false;
    await executor.insert(moderationCases).values({ mediaId: id, kind: 'appeal', appealStatement: statement });
    return true;
  }

  async transaction<T>(work: (tx: DbExecutor) => Promise<T>): Promise<T> {
    return this.db.transaction(work);
  }

  /** Uploads never completed: `failed` once the URL has been expired for an hour. Returns keys to delete. */
  async expireStaleUploads(): Promise<string[]> {
    const rows = await this.db
      .update(media)
      .set({ status: 'failed', failureReason: 'Upload was not completed in time', updatedAt: sql`now()` })
      .where(and(eq(media.status, 'awaiting_upload'), lt(media.uploadExpiresAt, sql`now() - interval '1 hour'`)))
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
