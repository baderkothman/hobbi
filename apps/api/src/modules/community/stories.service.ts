import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { sql, type SQL } from 'drizzle-orm';
import type { CreateStoryRequest, PageQuery, StoryPage, StoryView } from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess } from '../clubs/club-access.service.js';
import { MediaRepository } from '../media/media.repository.js';
import { MediaService, stagingKeyFor } from '../media/media.service.js';
import { PostsService, rethrowMediaInUse } from './posts.service.js';
import { isModerator, visibleStory } from './visibility.js';

/** Q-13 / BR-COM-5: stories last 24 hours from creation (Q-43). */
export const STORY_LIFETIME = '24 hours';
const PURGE_BATCH = 200;

interface StoryRow extends Record<string, unknown> {
  id: string;
  author_user_id: string;
  acting_club_id: string | null;
  caption: string | null;
  expires_ms: number;
  created_ms: number;
  at: string;
}

/** Stories (BR-COM-5): one image or video, visible to followers while unexpired, then purged. */
@Injectable()
export class StoriesService {
  private readonly logger = new Logger(StoriesService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly cursors: Cursors,
    private readonly clubAccess: ClubAccess,
    private readonly posts: PostsService,
    private readonly media: MediaService,
    private readonly mediaRepo: MediaRepository,
  ) {}

  async create(user: Principal, input: CreateStoryRequest): Promise<StoryView> {
    const acting = input.actingClubId ?? null;
    if (acting) await this.clubAccess.require(user, acting, 'community.moderate');
    else if (user.accountType !== 'explorer') {
      throw ProblemException.forbidden('Club accounts publish stories as a club: pass actingClubId.');
    }
    const id = await this.db.transaction(async (tx) => {
      await this.posts.checkMedia(tx, user, acting, [input.mediaId], 'story');
      const { rows } = await tx.execute<{ id: string }>(sql`
        INSERT INTO stories (author_user_id, acting_club_id, media_id, caption, expires_at)
        VALUES (${user.id}::uuid, ${acting}::uuid, ${input.mediaId}::uuid, ${input.caption || null}, now() + ${STORY_LIFETIME}::interval)
        RETURNING id`);
      return rows[0]!.id;
    }).catch(rethrowMediaInUse);
    const [view] = await this.views(user, sql`s.id = ${id}::uuid`, 1);
    return view!.view;
  }

  /**
   * Unexpired stories of people and clubs the viewer follows (muted clubs left out, BR-SOC-2), and
   * the viewer's own, newest first.
   */
  async feed(viewer: Principal, query: PageQuery): Promise<StoryPage> {
    const scope = { stories: viewer.id };
    const conditions: SQL[] = [
      sql`NOT EXISTS (SELECT 1 FROM club_follows mf WHERE mf.user_id = ${viewer.id}::uuid AND mf.club_id = s.acting_club_id AND mf.muted)`,
    ];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(s.created_at, s.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const rows = await this.views(viewer, sql.join(conditions, sql` AND `), query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map((r) => r.view),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.view.id }, scope) : null },
    };
  }

  private async views(viewer: Principal, where: SQL, limit: number): Promise<{ view: StoryView; at: string }[]> {
    const { rows } = await this.db.execute<StoryRow>(sql`
      SELECT s.id, s.author_user_id, s.acting_club_id, s.caption,
             (extract(epoch FROM s.expires_at) * 1000)::float8 AS expires_ms, (extract(epoch FROM s.created_at) * 1000)::float8 AS created_ms,
             s.created_at::text AS at
      FROM stories s WHERE ${visibleStory('s', viewer.id)} AND ${where}
      ORDER BY s.created_at DESC, s.id DESC LIMIT ${limit}`);
    const people = await this.posts.people(rows.filter((r) => !r.acting_club_id).map((r) => r.author_user_id));
    const clubs = await this.posts.clubs(rows.map((r) => r.acting_club_id));
    const media = await this.posts.mediaOf(
      'story',
      rows.map((r) => r.id),
      new Map(rows.map((r) => [r.id, r.author_user_id === viewer.id])),
    );
    return rows.flatMap((r) => {
      const item = media.get(r.id)?.[0];
      if (!item) return [];
      return [
        {
          at: r.at,
          view: {
            id: r.id,
            author: r.acting_club_id ? null : (people.get(r.author_user_id) ?? null),
            club: r.acting_club_id ? (clubs.get(r.acting_club_id) ?? null) : null,
            media: item,
            caption: r.caption,
            expiresAt: new Date(r.expires_ms).toISOString(),
            createdAt: new Date(r.created_ms).toISOString(),
          },
        },
      ];
    });
  }

  /** The author, or the acting club's moderators. Gone with its media. */
  async remove(user: Principal, storyId: string): Promise<void> {
    const key = await this.db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ media_id: string; author_user_id: string; acting_club_id: string | null }>(sql`
        SELECT s.media_id, s.author_user_id, s.acting_club_id FROM stories s
        WHERE s.id = ${storyId}::uuid AND ${visibleStory('s', user.id)} FOR UPDATE OF s`);
      const story = rows[0];
      if (!story) throw ProblemException.notFound('No such story.');
      if (story.author_user_id !== user.id) {
        const { rows: mod } = story.acting_club_id
          ? await tx.execute(sql`SELECT 1 WHERE ${isModerator(sql`${story.acting_club_id}::uuid`, user.id)}`)
          : { rows: [] };
        if (mod.length === 0) throw ProblemException.forbidden('Only the author can delete this story.');
      }
      await tx.execute(sql`DELETE FROM stories WHERE id = ${storyId}::uuid`);
      return this.mediaRepo.markDeletedIn(tx, story.media_id);
    });
    if (key) await this.media.deleteObjects([key, stagingKeyFor(key)]);
  }

  /** BR-COM-5: expired stories are deleted with their media, in batches; stories removed by admins stay for review (Q-38). Runs only with JOBS_ENABLED. */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async purgeExpired(): Promise<number> {
    let total = 0;
    try {
      for (;;) {
        const keys = await this.db.transaction(async (tx) => {
          const { rows } = await tx.execute<{ id: string; media_id: string }>(sql`
            SELECT id, media_id FROM stories WHERE expires_at <= now() AND status <> 'removed' ORDER BY expires_at LIMIT ${PURGE_BATCH} FOR UPDATE SKIP LOCKED`);
          if (rows.length === 0) return null;
          await tx.execute(sql`DELETE FROM stories WHERE id IN (${sql.join(rows.map((r) => sql`${r.id}::uuid`), sql`, `)})`);
          const found: string[] = [];
          for (const r of rows) {
            const key = await this.mediaRepo.markDeletedIn(tx, r.media_id);
            if (key) found.push(key, stagingKeyFor(key));
          }
          total += rows.length;
          return found;
        });
        if (keys === null) break;
        await this.media.deleteObjects(keys);
      }
      if (total) this.logger.log({ msg: 'expired stories purged', count: total });
    } catch (error) {
      this.logger.error({ msg: 'story purge failed' }, error instanceof Error ? error.stack : String(error));
    }
    return total;
  }
}
