import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import type {
  ClubFollowView,
  FollowingPage,
  FollowingQuery,
  PageQuery,
  PeopleSearchQuery,
  PersonPage,
  PersonSummary,
  PersonView,
} from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { clubFollows, userFollows } from '../../database/schema/index.js';
import { toPrefixQuery } from '../activities/search-query.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess } from '../clubs/club-access.service.js';
import { MediaService } from '../media/media.service.js';
import { lockPair, visiblePerson } from './blocks.service.js';

interface PersonRow extends Record<string, unknown> {
  id: string;
  display_name: string;
  username: string | null;
  avatar_media_id: string | null;
  at: string;
}

const notFound = () => ProblemException.notFound('No such person.');

/**
 * People and follows (BR-SOC-1..3, BR-SAF-1, Q-13). Profiles are public to signed-in accounts,
 * but only what Q-13 makes public: display name, username, bio, approved avatar and counts.
 * People shown are always active explorers without a block either way (`visiblePerson`).
 */
@Injectable()
export class SocialService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly cursors: Cursors,
    private readonly media: MediaService,
    private readonly clubAccess: ClubAccess,
  ) {}

  // ---------------------------------------------------------------- people

  /** Explorers by display name or username words (prefix); never email, phone or city. */
  async search(viewer: Principal, query: PeopleSearchQuery): Promise<PersonPage> {
    const tsquery = toPrefixQuery(query.q);
    if (!tsquery) return { data: [], page: { hasMore: false, nextCursor: null } };
    const scope = { q: query.q, viewer: viewer.id };
    const conditions: SQL[] = [
      sql`p.search_vector @@ to_tsquery('simple', ${tsquery})`,
      sql`p.user_id <> ${viewer.id}::uuid`,
      visiblePerson(sql`p.user_id`, viewer.id),
    ];
    if (query.cursor) {
      const after = this.cursors.decode<{ name: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(p.display_name, p.user_id) > (${after.name}, ${after.id}::uuid)`);
    }
    const { rows } = await this.db.execute<PersonRow>(sql`
      SELECT p.user_id AS id, p.display_name, p.username, p.avatar_media_id, '' AS at
      FROM user_profiles p
      WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY p.display_name, p.user_id
      LIMIT ${query.limit + 1}`);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: await this.summaries(page),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ name: last.display_name, id: last.id }, scope) : null },
    };
  }

  /** 404 unless visible to the caller; counts include only people the caller could see. */
  async get(viewer: Principal, userId: string): Promise<PersonView> {
    const { rows } = await this.db.execute<PersonRow & { bio: string | null; followers: number; following: number; i_follow: boolean; follows_me: boolean }>(sql`
      SELECT p.user_id AS id, p.display_name, p.username, p.avatar_media_id, p.bio, '' AS at,
        (SELECT count(*)::int FROM user_follows f WHERE f.followee_id = p.user_id AND ${visiblePerson(sql`f.follower_id`, viewer.id)}) AS followers,
        (SELECT count(*)::int FROM user_follows f WHERE f.follower_id = p.user_id AND ${visiblePerson(sql`f.followee_id`, viewer.id)}) AS following,
        EXISTS (SELECT 1 FROM user_follows f WHERE f.follower_id = ${viewer.id}::uuid AND f.followee_id = p.user_id) AS i_follow,
        EXISTS (SELECT 1 FROM user_follows f WHERE f.follower_id = p.user_id AND f.followee_id = ${viewer.id}::uuid) AS follows_me
      FROM user_profiles p
      WHERE p.user_id = ${userId}::uuid AND ${visiblePerson(sql`p.user_id`, viewer.id)}`);
    const row = rows[0];
    if (!row) throw notFound();
    const [summary] = await this.summaries([row]);
    return {
      ...summary!,
      bio: row.bio,
      followerCount: row.followers,
      followingCount: row.following,
      viewer: { following: row.i_follow, followsYou: row.follows_me, self: row.id === viewer.id },
    };
  }

  // --------------------------------------------------------------- follows

  /** BR-SOC-1: idempotent; the target must be visible (a block either way looks like 404). */
  async follow(viewer: Principal, userId: string): Promise<void> {
    if (userId === viewer.id) throw ProblemException.businessRule('CANNOT_FOLLOW_SELF', 'You cannot follow yourself');
    await this.db.transaction(async (tx) => {
      await lockPair(tx, viewer.id, userId);
      const { rows } = await tx.execute(sql`SELECT 1 WHERE ${visiblePerson(sql`${userId}::uuid`, viewer.id)}`);
      if (!rows.length) throw notFound();
      await tx.insert(userFollows).values({ followerId: viewer.id, followeeId: userId }).onConflictDoNothing();
    });
  }

  async unfollow(viewer: Principal, userId: string): Promise<void> {
    await this.db.delete(userFollows).where(and(eq(userFollows.followerId, viewer.id), eq(userFollows.followeeId, userId)));
  }

  async followClub(viewer: Principal, clubId: string): Promise<ClubFollowView> {
    await this.requireActiveClub(clubId);
    await this.db.insert(clubFollows).values({ userId: viewer.id, clubId }).onConflictDoNothing();
    return this.clubFollow(viewer, clubId);
  }

  /** BR-SOC-2: only an existing follow can be muted or unmuted. */
  async updateClubFollow(viewer: Principal, clubId: string, muted: boolean): Promise<ClubFollowView> {
    await this.requireActiveClub(clubId);
    const rows = await this.db
      .update(clubFollows)
      .set({ muted, updatedAt: sql`now()` })
      .where(and(eq(clubFollows.userId, viewer.id), eq(clubFollows.clubId, clubId)))
      .returning({ clubId: clubFollows.clubId });
    if (!rows.length) throw ProblemException.conflict('NOT_FOLLOWING', 'Not following this club', 'Follow it first.');
    return this.clubFollow(viewer, clubId);
  }

  async unfollowClub(viewer: Principal, clubId: string): Promise<void> {
    await this.db.delete(clubFollows).where(and(eq(clubFollows.userId, viewer.id), eq(clubFollows.clubId, clubId)));
  }

  // ----------------------------------------------------------------- lists

  async followers(viewer: Principal, userId: string, query: PageQuery): Promise<PersonPage> {
    await this.requireVisible(viewer, userId);
    return this.personPage(viewer, sql`SELECT f.follower_id AS user_id, f.created_at FROM user_follows f WHERE f.followee_id = ${userId}::uuid`, query, { followers: userId });
  }

  async following(viewer: Principal, userId: string, query: FollowingQuery): Promise<FollowingPage> {
    await this.requireVisible(viewer, userId);
    if (query.type === 'person') {
      const people = await this.personPage(
        viewer,
        sql`SELECT f.followee_id AS user_id, f.created_at FROM user_follows f WHERE f.follower_id = ${userId}::uuid`,
        query,
        { following: userId, type: 'person' },
        true,
      );
      return {
        data: people.data.map(({ followedAt, ...person }) => ({ type: 'person' as const, person, club: null, followedAt: followedAt! })),
        page: people.page,
      };
    }
    const scope = { following: userId, type: 'club' };
    const conditions: SQL[] = [sql`cf.user_id = ${userId}::uuid`, sql`c.status = 'active'`, sql`c.deleted_at IS NULL`];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(cf.created_at, cf.club_id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const { rows } = await this.db.execute<{ id: string; slug: string; name: string; verified: boolean; muted: boolean; at: string; followed_ms: number }>(sql`
      SELECT c.id, c.slug, c.name, c.verification_status = 'verified' AS verified, cf.muted, cf.created_at::text AS at,
             (extract(epoch FROM cf.created_at) * 1000)::float8 AS followed_ms
      FROM club_follows cf JOIN clubs c ON c.id = cf.club_id
      WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY cf.created_at DESC, cf.club_id DESC
      LIMIT ${query.limit + 1}`);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map((r) => ({
        type: 'club' as const,
        person: null,
        club: { id: r.id, slug: r.slug, name: r.name, verified: r.verified, muted: userId === viewer.id ? r.muted : null },
        followedAt: new Date(r.followed_ms).toISOString(),
      })),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  /** People both the caller and `userId` follow (BR-SOC-3). */
  async mutual(viewer: Principal, userId: string, query: PageQuery): Promise<PersonPage> {
    await this.requireVisible(viewer, userId);
    return this.personPage(
      viewer,
      sql`SELECT a.followee_id AS user_id, greatest(a.created_at, b.created_at) AS created_at
          FROM user_follows a JOIN user_follows b ON b.followee_id = a.followee_id
          WHERE a.follower_id = ${viewer.id}::uuid AND b.follower_id = ${userId}::uuid`,
      query,
      { mutual: userId, viewer: viewer.id },
    );
  }

  /** People who follow the caller back (Q-13). */
  async friends(viewer: Principal, query: PageQuery): Promise<PersonPage> {
    return this.personPage(
      viewer,
      sql`SELECT a.followee_id AS user_id, greatest(a.created_at, b.created_at) AS created_at
          FROM user_follows a JOIN user_follows b ON b.follower_id = a.followee_id AND b.followee_id = a.follower_id
          WHERE a.follower_id = ${viewer.id}::uuid`,
      query,
      { friends: viewer.id },
    );
  }

  /** Staff with `analytics.view`: public profile fields only; people who blocked the caller stay hidden. */
  async clubFollowers(viewer: Principal, clubId: string, query: PageQuery): Promise<PersonPage> {
    await this.clubAccess.require(viewer, clubId, 'analytics.view');
    return this.personPage(viewer, sql`SELECT cf.user_id, cf.created_at FROM club_follows cf WHERE cf.club_id = ${clubId}::uuid`, query, { clubFollowers: clubId });
  }

  // --------------------------------------------------------------- helpers

  private async personPage(
    viewer: Principal,
    source: SQL,
    query: PageQuery,
    scope: Record<string, string>,
    withFollowedAt = false,
  ): Promise<{ data: (PersonSummary & { followedAt?: string })[]; page: PersonPage['page'] }> {
    const conditions: SQL[] = [visiblePerson(sql`x.user_id`, viewer.id)];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(x.created_at, x.user_id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const { rows } = await this.db.execute<PersonRow & { followed_ms: number }>(sql`
      SELECT p.user_id AS id, p.display_name, p.username, p.avatar_media_id, x.created_at::text AS at,
             (extract(epoch FROM x.created_at) * 1000)::float8 AS followed_ms
      FROM (${source}) AS x(user_id, created_at)
      JOIN user_profiles p ON p.user_id = x.user_id
      WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY x.created_at DESC, x.user_id DESC
      LIMIT ${query.limit + 1}`);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const people = await this.summaries(page);
    return {
      data: people.map((p, i) => (withFollowedAt ? { ...p, followedAt: new Date(page[i]!.followed_ms).toISOString() } : p)),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  private async summaries(rows: PersonRow[]): Promise<PersonSummary[]> {
    const avatars = await this.media.publicImages(rows.map((r) => r.avatar_media_id));
    return rows.map((r) => ({
      id: r.id,
      displayName: r.display_name,
      username: r.username,
      avatar: (r.avatar_media_id && avatars.get(r.avatar_media_id)) || null,
    }));
  }

  private async requireVisible(viewer: Principal, userId: string): Promise<void> {
    const { rows } = await this.db.execute(sql`SELECT 1 WHERE ${visiblePerson(sql`${userId}::uuid`, viewer.id)}`);
    if (!rows.length) throw notFound();
  }

  private async requireActiveClub(clubId: string): Promise<void> {
    const club = await this.clubAccess.findClub(clubId);
    if (!club || club.status !== 'active') throw ProblemException.notFound('No such club.');
  }

  private async clubFollow(viewer: Principal, clubId: string): Promise<ClubFollowView> {
    const [row] = await this.db
      .select()
      .from(clubFollows)
      .where(and(eq(clubFollows.userId, viewer.id), eq(clubFollows.clubId, clubId)));
    return { clubId, muted: row!.muted, followedAt: row!.createdAt.toISOString() };
  }
}
