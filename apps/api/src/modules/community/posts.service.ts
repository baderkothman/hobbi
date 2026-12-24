import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import {
  PINS_PER_CLUB,
  type CommentPage,
  type CommentView,
  type ContentMedia,
  type CreateCommentRequest,
  type CreatePostRequest,
  type PageQuery,
  type PersonSummary,
  type PostPage,
  type PostView,
  type UpdatePostRequest,
} from '@hobbi/validation';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { isUniqueViolation } from '../../database/errors.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database, type DbExecutor, type Transaction } from '../../database/database.module.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess } from '../clubs/club-access.service.js';
import { MediaRepository } from '../media/media.repository.js';
import { MediaService, stagingKeyFor } from '../media/media.service.js';
import { visiblePerson } from '../social/blocks.service.js';
import { isMember, isModerator, isStaff, visibleComment, visiblePost } from './visibility.js';

const ms = (column: string) => sql.raw(`(extract(epoch FROM ${column}) * 1000)::float8`);
const iso = (value: number | null) => (value === null ? null : new Date(value).toISOString());
const notFound = () => ProblemException.notFound('No such post.');

/** Two requests attaching the same media at once: the unique index decides, and the loser gets 422. */
export function rethrowMediaInUse(error: unknown): never {
  if (isUniqueViolation(error, 'post_media_media_uq') || isUniqueViolation(error, 'stories_media_uq')) {
    throw ProblemException.businessRule('INVALID_POST_MEDIA', 'Media cannot be used here', 'That media is already used by a post or story.');
  }
  throw error;
}
const notAllowed = (detail: string) =>
  new ProblemException({ status: HttpStatus.FORBIDDEN, code: 'POST_NOT_ALLOWED', title: 'You cannot post here', detail });

type ClubRef = { id: string; slug: string; name: string; verified: boolean };

interface PostRow extends Record<string, unknown> {
  id: string;
  author_user_id: string;
  acting_club_id: string | null;
  community_club_id: string | null;
  body: string;
  visibility: PostView['visibility'];
  status: PostView['status'];
  pinned: boolean;
  created_ms: number;
  edited_ms: number | null;
  at: string;
  like_count: number;
  comment_count: number;
  liked: boolean;
  can_moderate: boolean;
}

interface CommentRow extends Record<string, unknown> {
  id: string;
  post_id: string;
  author_user_id: string;
  acting_club_id: string | null;
  body: string;
  status: CommentView['status'];
  created_ms: number;
  at: string;
  post_author: string;
  can_moderate: boolean;
}

/**
 * Posts, likes and comments (BR-COM-1..4, BR-COM-7). What anyone sees goes through
 * `visiblePost` / `visibleComment`; text is plain and never rendered as HTML.
 */
@Injectable()
export class PostsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly cursors: Cursors,
    private readonly clubAccess: ClubAccess,
    private readonly media: MediaService,
    private readonly mediaRepo: MediaRepository,
    private readonly audit: AuditLogService,
  ) {}

  // ------------------------------------------------------------------ views

  private async rows(viewer: Principal | null, where: SQL, order: SQL, limit: number): Promise<PostRow[]> {
    const v = viewer?.id ?? null;
    const { rows } = await this.db.execute<PostRow>(sql`
      SELECT p.id, p.author_user_id, p.acting_club_id, p.community_club_id, p.body, p.visibility, p.status, p.pinned_at IS NOT NULL AS pinned,
             ${ms('p.created_at')} AS created_ms, ${ms('p.edited_at')} AS edited_ms, p.created_at::text AS at,
             (SELECT count(*)::int FROM post_likes l WHERE l.post_id = p.id) AS like_count,
             (SELECT count(*)::int FROM post_comments c WHERE c.post_id = p.id AND ${visibleComment('c', 'p', v)}) AS comment_count,
             ${v ? sql`EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.user_id = ${v}::uuid)` : sql`false`} AS liked,
             ${v ? sql`(p.community_club_id IS NOT NULL AND ${isModerator(sql`p.community_club_id`, v)})` : sql`false`} AS can_moderate
      FROM posts p
      WHERE ${visiblePost('p', v)} AND ${where}
      ORDER BY ${order} LIMIT ${limit}`);
    return rows;
  }

  private async toViews(viewer: Principal | null, rows: PostRow[]): Promise<PostView[]> {
    if (rows.length === 0) return [];
    const people = await this.people(rows.filter((r) => !r.acting_club_id).map((r) => r.author_user_id));
    const clubs = await this.clubs(rows.flatMap((r) => [r.acting_club_id, r.community_club_id]));
    const media = await this.mediaOf(
      'post',
      rows.map((r) => r.id),
      new Map(rows.map((r) => [r.id, r.author_user_id === viewer?.id])),
    );
    return rows.map((r) => ({
      id: r.id,
      author: r.acting_club_id ? null : (people.get(r.author_user_id) ?? null),
      club: r.acting_club_id ? (clubs.get(r.acting_club_id) ?? null) : null,
      community: r.community_club_id ? (clubs.get(r.community_club_id) ?? null) : null,
      body: r.body,
      visibility: r.visibility,
      status: r.status,
      pinned: r.pinned,
      media: media.get(r.id) ?? [],
      likeCount: r.like_count,
      commentCount: r.comment_count,
      viewer: {
        liked: r.liked,
        canEdit: viewer?.id === r.author_user_id,
        canDelete: viewer?.id === r.author_user_id || r.can_moderate,
        canModerate: r.can_moderate,
      },
      createdAt: new Date(r.created_ms).toISOString(),
      editedAt: iso(r.edited_ms),
    }));
  }

  async people(ids: readonly string[]): Promise<Map<string, PersonSummary>> {
    const wanted = [...new Set(ids)];
    const result = new Map<string, PersonSummary>();
    if (wanted.length === 0) return result;
    const { rows } = await this.db.execute<{ id: string; display_name: string; username: string | null; avatar_media_id: string | null }>(sql`
      SELECT p.user_id AS id, p.display_name, p.username, p.avatar_media_id FROM user_profiles p
      WHERE p.user_id IN (${sql.join(wanted.map((id) => sql`${id}::uuid`), sql`, `)})`);
    // The people passed in are already visible to the viewer (the content rules check blocks and status).
    const avatars = await this.media.publicImages(rows.map((r) => r.avatar_media_id));
    for (const r of rows) result.set(r.id, { id: r.id, displayName: r.display_name, username: r.username, avatar: (r.avatar_media_id && avatars.get(r.avatar_media_id)) || null });
    return result;
  }

  async clubs(ids: readonly (string | null)[]): Promise<Map<string, ClubRef>> {
    const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    const result = new Map<string, ClubRef>();
    if (wanted.length === 0) return result;
    const { rows } = await this.db.execute<ClubRef>(sql`
      SELECT k.id, k.slug, k.name, k.verification_status = 'verified' AS verified FROM clubs k
      WHERE k.id IN (${sql.join(wanted.map((id) => sql`${id}::uuid`), sql`, `)})`);
    for (const r of rows) result.set(r.id, r);
    return result;
  }

  /** Approved media with a fresh link; media still in moderation only for the author (BR-COM-3). */
  async mediaOf(kind: 'post' | 'story', ownerIds: string[], authorView: Map<string, boolean>): Promise<Map<string, ContentMedia[]>> {
    const result = new Map<string, ContentMedia[]>();
    if (ownerIds.length === 0) return result;
    const ids = sql.join(ownerIds.map((id) => sql`${id}::uuid`), sql`, `);
    const { rows } = await this.db.execute<{ owner_id: string; id: string; kind: 'image' | 'video'; status: string; storage_key: string }>(
      kind === 'post'
        ? sql`SELECT pm.post_id AS owner_id, m.id, m.kind, m.status, m.storage_key FROM post_media pm JOIN media m ON m.id = pm.media_id
              WHERE pm.post_id IN (${ids}) AND m.status IN ('pending_moderation', 'approved') ORDER BY pm.post_id, pm.position`
        : sql`SELECT s.id AS owner_id, m.id, m.kind, m.status, m.storage_key FROM stories s JOIN media m ON m.id = s.media_id
              WHERE s.id IN (${ids}) AND m.status IN ('pending_moderation', 'approved')`,
    );
    for (const r of rows) {
      if (r.status !== 'approved' && !authorView.get(r.owner_id)) continue;
      const link = r.status === 'approved' ? await this.media.downloadLink({ storageKey: r.storage_key }) : null;
      const list = result.get(r.owner_id) ?? [];
      list.push({ mediaId: r.id, kind: r.kind, status: r.status as ContentMedia['status'], url: link?.url ?? null, urlExpiresAt: link?.expiresAt ?? null });
      result.set(r.owner_id, list);
    }
    return result;
  }

  async view(viewer: Principal | null, postId: string): Promise<PostView> {
    const rows = await this.rows(viewer, sql`p.id = ${postId}::uuid`, sql`p.id`, 1);
    if (rows.length === 0) throw notFound();
    return (await this.toViews(viewer, rows))[0]!;
  }

  private async page(viewer: Principal | null, where: SQL[], query: PageQuery, scope: Record<string, unknown>): Promise<PostPage> {
    const conditions = [...where];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(p.created_at, p.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const rows = await this.rows(viewer, sql.join(conditions, sql` AND `), sql`p.created_at DESC, p.id DESC`, query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: await this.toViews(viewer, page),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  // ------------------------------------------------------------------ lists

  /**
   * Followed people, followed clubs that are not muted (BR-SOC-2), and the viewer's communities.
   * Club accounts see the communities of the clubs they staff. Newest first.
   */
  async feed(viewer: Principal, query: PageQuery): Promise<PostPage> {
    const v = viewer.id;
    const source =
      viewer.accountType === 'club'
        ? sql`(p.community_club_id IS NOT NULL AND ${isStaff(sql`p.community_club_id`, v)})`
        : sql`(
            (p.acting_club_id IS NULL AND (p.author_user_id = ${v}::uuid
              OR EXISTS (SELECT 1 FROM user_follows f WHERE f.follower_id = ${v}::uuid AND f.followee_id = p.author_user_id)))
            OR (p.community_club_id IS NOT NULL AND (${isMember(sql`p.community_club_id`, v)}
              OR EXISTS (SELECT 1 FROM club_follows cf WHERE cf.user_id = ${v}::uuid AND cf.club_id = p.community_club_id AND NOT cf.muted))))
          AND NOT EXISTS (SELECT 1 FROM club_follows mf WHERE mf.user_id = ${v}::uuid AND mf.club_id = p.acting_club_id AND mf.muted)`;
    return this.page(viewer, [source], query, { feed: v });
  }

  /** A person's own posts (not those made as a club). The person must be visible. */
  async listPerson(viewer: Principal, userId: string, query: PageQuery): Promise<PostPage> {
    const { rows } = await this.db.execute(sql`SELECT 1 WHERE ${visiblePerson(sql`${userId}::uuid`, viewer.id)}`);
    if (rows.length === 0) throw ProblemException.notFound('No such explorer.');
    return this.page(viewer, [sql`p.author_user_id = ${userId}::uuid`, sql`p.acting_club_id IS NULL`], query, { person: userId });
  }

  /** A club's community, pinned posts first on the first page (at most PINS_PER_CLUB), then by date. */
  async listClub(viewer: Principal | null, clubId: string, query: PageQuery): Promise<PostPage> {
    await this.clubAccess.require(viewer, clubId, 'public');
    const base = sql`p.community_club_id = ${clubId}::uuid`;
    const page = await this.page(viewer, [base, sql`p.pinned_at IS NULL`], query, { club: clubId });
    if (query.cursor) return page;
    const pinned = await this.rows(viewer, sql`${base} AND p.pinned_at IS NOT NULL`, sql`p.pinned_at DESC, p.id DESC`, PINS_PER_CLUB);
    return { ...page, data: [...(await this.toViews(viewer, pinned)), ...page.data] };
  }

  // ----------------------------------------------------------------- writes

  /** BR-COM-1, BR-COM-3. */
  async create(user: Principal, input: CreatePostRequest): Promise<PostView> {
    let community = input.communityClubId ?? null;
    const acting = input.actingClubId ?? null;
    if (acting) {
      await this.clubAccess.require(user, acting, 'community.moderate');
      community = acting;
    } else if (user.accountType !== 'explorer') {
      throw notAllowed('Club accounts post as a club: pass actingClubId.');
    }
    if (community && !acting) {
      const { club } = await this.clubAccess.require(user, community, 'public');
      if (club.status !== 'active') throw ProblemException.notFound('No such club.');
      const { rows } = await this.db.execute(sql`SELECT 1 WHERE ${isMember(sql`${community}::uuid`, user.id)} OR ${isStaff(sql`${community}::uuid`, user.id)}`);
      if (rows.length === 0) {
        throw new ProblemException({ status: HttpStatus.FORBIDDEN, code: 'NOT_A_MEMBER', title: 'Members only', detail: 'Join the club’s community to post in it (BR-COM-1).' });
      }
    }
    const id = await this.db.transaction(async (tx) => {
      await this.checkMedia(tx, user, acting, input.mediaIds, 'post');
      const { rows } = await tx.execute<{ id: string }>(sql`
        INSERT INTO posts (author_user_id, acting_club_id, community_club_id, body, visibility)
        VALUES (${user.id}::uuid, ${acting}::uuid, ${community}::uuid, ${input.body}, ${input.visibility}::post_visibility) RETURNING id`);
      const postId = rows[0]!.id;
      for (const [position, mediaId] of input.mediaIds.entries()) {
        await tx.execute(sql`INSERT INTO post_media (post_id, media_id, position) VALUES (${postId}::uuid, ${mediaId}::uuid, ${position})`);
      }
      return postId;
    }).catch(rethrowMediaInUse);
    return this.view(user, id);
  }

  /**
   * Media for a post or story: the author's own upload of that purpose (or the acting club's),
   * uploaded and not yet used anywhere, never failed, rejected or deleted (BR-COM-3).
   */
  async checkMedia(tx: Transaction, user: Principal, acting: string | null, mediaIds: readonly string[], purpose: 'post' | 'story'): Promise<void> {
    if (mediaIds.length === 0) return;
    const owner = acting ? sql`m.owner_club_id = ${acting}::uuid` : sql`m.owner_user_id = ${user.id}::uuid AND m.owner_club_id IS NULL`;
    const { rows } = await tx.execute<{ id: string }>(sql`
      SELECT m.id FROM media m
      WHERE m.id IN (${sql.join(mediaIds.map((id) => sql`${id}::uuid`), sql`, `)})
        AND m.purpose = ${purpose}::media_purpose AND m.status IN ('pending_moderation', 'approved') AND ${owner}
        AND NOT EXISTS (SELECT 1 FROM post_media pm WHERE pm.media_id = m.id)
        AND NOT EXISTS (SELECT 1 FROM stories s WHERE s.media_id = m.id)
      FOR UPDATE OF m`);
    if (rows.length !== new Set(mediaIds).size) {
      throw ProblemException.businessRule(
        'INVALID_POST_MEDIA',
        'Media cannot be used here',
        `Use your own completed \`${purpose}\` uploads (or the club's), each once, that were not rejected or deleted.`,
      );
    }
  }

  /** The author only (RBAC). Visibility `members` needs a community. */
  async update(user: Principal, postId: string, input: UpdatePostRequest): Promise<PostView> {
    const post = await this.own(user, postId);
    if (input.visibility === 'members' && !post.community_club_id) {
      throw ProblemException.businessRule('POST_NOT_ALLOWED', '`members` needs a community', 'Only posts inside a club community can be for members.');
    }
    if (input.body !== undefined && input.body.trim().length === 0) {
      const { rows } = await this.db.execute(sql`SELECT 1 FROM post_media WHERE post_id = ${postId}::uuid LIMIT 1`);
      if (rows.length === 0) throw ProblemException.businessRule('POST_NOT_ALLOWED', 'A post needs text or media');
    }
    await this.db.execute(sql`
      UPDATE posts SET body = coalesce(${input.body ?? null}, body),
                       visibility = coalesce(${input.visibility ?? null}::post_visibility, visibility),
                       edited_at = now(), updated_at = now()
      WHERE id = ${postId}::uuid`);
    return this.view(user, postId);
  }

  /** The author, or the community's moderators. Gone for good, with its media (and their files). */
  async remove(user: Principal, postId: string): Promise<void> {
    const keys = await this.db.transaction(async (tx) => {
      const post = await this.visibleRow(tx, user, postId);
      const moderator = post.community_club_id ? await this.isModeratorOf(tx, post.community_club_id, user.id) : false;
      if (post.author_user_id !== user.id && !moderator) throw ProblemException.forbidden('Only the author or the community’s moderators can delete this post.');
      const { rows } = await tx.execute<{ media_id: string }>(sql`SELECT media_id FROM post_media WHERE post_id = ${postId}::uuid`);
      await tx.execute(sql`DELETE FROM posts WHERE id = ${postId}::uuid`);
      const deleted: string[] = [];
      for (const r of rows) {
        const key = await this.mediaRepo.markDeletedIn(tx, r.media_id);
        if (key) deleted.push(key, stagingKeyFor(key));
      }
      return deleted;
    });
    await this.media.deleteObjects(keys);
  }

  // ---------------------------------------------------------------- likes

  async like(user: Principal, postId: string): Promise<void> {
    await this.visibleRow(this.db, user, postId);
    await this.db.execute(sql`INSERT INTO post_likes (post_id, user_id) VALUES (${postId}::uuid, ${user.id}::uuid) ON CONFLICT DO NOTHING`);
  }

  async unlike(user: Principal, postId: string): Promise<void> {
    await this.db.execute(sql`DELETE FROM post_likes WHERE post_id = ${postId}::uuid AND user_id = ${user.id}::uuid`);
  }

  // ------------------------------------------------------------- comments

  /** Oldest first; the post must be visible. */
  async comments(viewer: Principal | null, postId: string, query: PageQuery): Promise<CommentPage> {
    await this.visibleRow(this.db, viewer, postId);
    const v = viewer?.id ?? null;
    const scope = { post: postId };
    const conditions: SQL[] = [sql`c.post_id = ${postId}::uuid`, visibleComment('c', 'p', v)];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(c.created_at, c.id) > (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const { rows } = await this.db.execute<CommentRow>(sql`
      SELECT c.id, c.post_id, c.author_user_id, c.acting_club_id, c.body, c.status, ${ms('c.created_at')} AS created_ms, c.created_at::text AS at,
             p.author_user_id AS post_author,
             ${v ? sql`(p.community_club_id IS NOT NULL AND ${isModerator(sql`p.community_club_id`, v)})` : sql`false`} AS can_moderate
      FROM post_comments c JOIN posts p ON p.id = c.post_id
      WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY c.created_at ASC, c.id ASC LIMIT ${query.limit + 1}`);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: await this.commentViews(viewer, page),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  private async commentViews(viewer: Principal | null, rows: CommentRow[]): Promise<CommentView[]> {
    const people = await this.people(rows.filter((r) => !r.acting_club_id).map((r) => r.author_user_id));
    const clubs = await this.clubs(rows.map((r) => r.acting_club_id));
    return rows.map((r) => ({
      id: r.id,
      postId: r.post_id,
      author: r.acting_club_id ? null : (people.get(r.author_user_id) ?? null),
      club: r.acting_club_id ? (clubs.get(r.acting_club_id) ?? null) : null,
      body: r.body,
      status: r.status,
      viewer: { canDelete: viewer !== null && (viewer.id === r.author_user_id || viewer.id === r.post_author || r.can_moderate) },
      createdAt: new Date(r.created_ms).toISOString(),
    }));
  }

  /** The post must be visible (which also rules out a block with its author). */
  async comment(user: Principal, postId: string, input: CreateCommentRequest): Promise<CommentView> {
    await this.visibleRow(this.db, user, postId);
    const acting = input.actingClubId ?? null;
    if (acting) await this.clubAccess.require(user, acting, 'community.moderate');
    else if (user.accountType !== 'explorer') throw notAllowed('Club accounts comment as a club: pass actingClubId.');
    const { rows } = await this.db.execute<{ id: string }>(sql`
      INSERT INTO post_comments (post_id, author_user_id, acting_club_id, body)
      VALUES (${postId}::uuid, ${user.id}::uuid, ${acting}::uuid, ${input.body}) RETURNING id`);
    const { rows: found } = await this.db.execute<CommentRow>(sql`
      SELECT c.id, c.post_id, c.author_user_id, c.acting_club_id, c.body, c.status, ${ms('c.created_at')} AS created_ms, c.created_at::text AS at,
             p.author_user_id AS post_author, false AS can_moderate
      FROM post_comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ${rows[0]!.id}::uuid`);
    return (await this.commentViews(user, found))[0]!;
  }

  /** BR-COM-7: the comment's author, the post's author, or the community's moderators. */
  async deleteComment(user: Principal, commentId: string): Promise<void> {
    const { rows } = await this.db.execute<{ post_id: string; author_user_id: string; post_author: string; community_club_id: string | null }>(sql`
      SELECT c.post_id, c.author_user_id, p.author_user_id AS post_author, p.community_club_id
      FROM post_comments c JOIN posts p ON p.id = c.post_id
      WHERE c.id = ${commentId}::uuid AND ${visibleComment('c', 'p', user.id)}`);
    const comment = rows[0];
    if (!comment) throw ProblemException.notFound('No such comment.');
    const moderator = comment.community_club_id ? await this.isModeratorOf(this.db, comment.community_club_id, user.id) : false;
    if (user.id !== comment.author_user_id && user.id !== comment.post_author && !moderator) {
      throw ProblemException.forbidden('Only the comment’s author, the post’s author or the community’s moderators can delete it.');
    }
    await this.db.execute(sql`DELETE FROM post_comments WHERE id = ${commentId}::uuid`);
  }

  // ------------------------------------------------------------ moderation

  /** BR-COM-4: community posts only, by its moderators; at most PINS_PER_CLUB pinned. Idempotent. */
  async setPinned(user: Principal, postId: string, pinned: boolean): Promise<PostView> {
    await this.db.transaction(async (tx) => {
      const post = await this.moderated(tx, user, postId);
      if (pinned === post.pinned) return;
      if (pinned) {
        if (post.status !== 'active') throw ProblemException.conflict('POST_NOT_ALLOWED', 'Only visible posts can be pinned');
        // Serialize pins per club, so two moderators cannot both take the last slot.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`pins:${post.community_club_id}`}))`);
        const { rows } = await tx.execute<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM posts WHERE community_club_id = ${post.community_club_id}::uuid AND pinned_at IS NOT NULL`,
        );
        if ((rows[0]?.n ?? 0) >= PINS_PER_CLUB) {
          throw ProblemException.conflict('PIN_LIMIT_REACHED', 'Too many pinned posts', `A community can pin ${PINS_PER_CLUB} posts; unpin one first.`);
        }
      }
      await tx.execute(sql`UPDATE posts SET pinned_at = ${pinned ? sql`now()` : sql`NULL`}, updated_at = now() WHERE id = ${postId}::uuid`);
    });
    return this.view(user, postId);
  }

  /** BR-COM-4: hidden from everyone but the author and moderators. Audit-logged (RBAC). Idempotent. */
  async setHidden(user: Principal, postId: string, hidden: boolean, requestId?: string): Promise<PostView> {
    await this.db.transaction(async (tx) => {
      const post = await this.moderated(tx, user, postId);
      const target = hidden ? 'hidden' : 'active';
      if (post.status === target) return;
      await tx.execute(sql`UPDATE posts SET status = ${target}::content_status, pinned_at = ${hidden ? sql`NULL` : sql`pinned_at`}, updated_at = now() WHERE id = ${postId}::uuid`);
      await this.audit.record(tx, {
        actor: user,
        action: hidden ? 'community.post.hidden' : 'community.post.unhidden',
        targetType: 'post',
        targetId: postId,
        clubId: post.community_club_id,
        requestId,
      });
    });
    return this.view(user, postId);
  }

  // --------------------------------------------------------------- helpers

  private async visibleRow(
    executor: DbExecutor,
    viewer: Principal | null,
    postId: string,
  ): Promise<{ author_user_id: string; community_club_id: string | null; status: string; pinned: boolean }> {
    const { rows } = await executor.execute<{ author_user_id: string; community_club_id: string | null; status: string; pinned: boolean }>(sql`
      SELECT p.author_user_id, p.community_club_id, p.status, p.pinned_at IS NOT NULL AS pinned FROM posts p
      WHERE p.id = ${postId}::uuid AND ${visiblePost('p', viewer?.id ?? null)}`);
    if (!rows[0]) throw notFound();
    return rows[0];
  }

  private async own(user: Principal, postId: string) {
    const post = await this.visibleRow(this.db, user, postId);
    if (post.author_user_id !== user.id) throw ProblemException.forbidden('Only the author can edit this post.');
    return post;
  }

  private async moderated(tx: Transaction, user: Principal, postId: string) {
    const post = await this.visibleRow(tx, user, postId);
    if (!post.community_club_id || !(await this.isModeratorOf(tx, post.community_club_id, user.id))) {
      throw ProblemException.forbidden('Only the community’s moderators (`community.moderate`) can do this.');
    }
    await tx.execute(sql`SELECT 1 FROM posts WHERE id = ${postId}::uuid FOR UPDATE`);
    return post;
  }

  private async isModeratorOf(executor: DbExecutor, clubId: string, userId: string): Promise<boolean> {
    const { rows } = await executor.execute(sql`SELECT 1 WHERE ${isModerator(sql`${clubId}::uuid`, userId)}`);
    return rows.length > 0;
  }
}
