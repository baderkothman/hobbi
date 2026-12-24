import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { MembershipPage, MembershipView, PageQuery } from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database, type DbExecutor } from '../../database/database.module.js';
import { isUniqueViolation } from '../../database/errors.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess } from '../clubs/club-access.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { visiblePerson } from '../social/blocks.service.js';
import { PostsService } from './posts.service.js';
import { isMember, isModerator } from './visibility.js';

interface MembershipRow extends Record<string, unknown> {
  id: string;
  club_id: string;
  user_id: string;
  status: MembershipView['status'];
  created_ms: number;
  decided_ms: number | null;
  at: string;
  visible: boolean;
}

const COLUMNS = (viewer: string, staffView: boolean) => sql`m.id, m.club_id, m.user_id, m.status,
  (extract(epoch FROM m.created_at) * 1000)::float8 AS created_ms, (extract(epoch FROM m.decided_at) * 1000)::float8 AS decided_ms,
  m.created_at::text AS at,
  ${
    staffView
      ? // Staff see every active explorer in their community; blocks are between people (Q-34).
        sql`EXISTS (SELECT 1 FROM users mu WHERE mu.id = m.user_id AND mu.status = 'active')`
      : visiblePerson(sql`m.user_id`, viewer)
  } AS visible`;

/** Club community memberships (BR-COM-6). */
@Injectable()
export class MembershipsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly cursors: Cursors,
    private readonly clubAccess: ClubAccess,
    private readonly notifications: NotificationsService,
    private readonly posts: PostsService,
  ) {}

  /** Explorers only. `open` clubs make the membership active at once; `approval` clubs queue it. */
  async request(user: Principal, clubId: string): Promise<MembershipView> {
    const { club } = await this.clubAccess.require(user, clubId, 'public');
    if (club.status !== 'active') throw ProblemException.notFound('No such club.');
    const { rows: settings } = await this.db.execute<{ membership_mode: 'open' | 'approval' }>(
      sql`SELECT membership_mode FROM club_settings WHERE club_id = ${clubId}::uuid`,
    );
    // Q-46: someone the moderators removed goes through approval again, even in an `open` club.
    const { rows: removed } = await this.db.execute(
      sql`SELECT 1 FROM club_memberships WHERE club_id = ${clubId}::uuid AND user_id = ${user.id}::uuid AND status = 'removed' LIMIT 1`,
    );
    const open = settings[0]?.membership_mode === 'open' && removed.length === 0;
    const id = await this.db
      .transaction(async (tx) => {
        const { rows } = await tx.execute<{ id: string }>(sql`
          INSERT INTO club_memberships (club_id, user_id, status, decided_at)
          VALUES (${clubId}::uuid, ${user.id}::uuid, ${open ? 'active' : 'pending'}::membership_status, ${open ? sql`now()` : sql`NULL`})
          RETURNING id`);
        if (!open) {
          await this.notifications.toClubStaff(
            tx,
            clubId,
            'community.moderate',
            { type: 'membership.requested', title: club.name, body: `${user.displayName} asked to join the community`, data: { clubId, membershipId: rows[0]!.id } },
            user.id,
          );
        }
        return rows[0]!.id;
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error, 'club_memberships_live_uq')) {
          throw ProblemException.conflict('MEMBERSHIP_EXISTS', 'Already a member or pending', 'Withdraw a pending request, or leave, first.');
        }
        throw error;
      });
    return this.one(this.db, user, id, false);
  }

  /** Pending requests, oldest first (staff with `community.moderate`). */
  async requests(user: Principal, clubId: string, query: PageQuery): Promise<MembershipPage> {
    await this.clubAccess.require(user, clubId, 'community.moderate');
    return this.page(user, clubId, sql`m.status = 'pending'`, query, 'asc', true);
  }

  /** Active members, newest first: for members and the community's moderators. */
  async members(user: Principal, clubId: string, query: PageQuery): Promise<MembershipPage> {
    await this.clubAccess.require(user, clubId, 'public');
    const { rows } = await this.db.execute<{ moderator: boolean; member: boolean }>(sql`
      SELECT ${isModerator(sql`${clubId}::uuid`, user.id)} AS moderator, ${isMember(sql`${clubId}::uuid`, user.id)} AS member`);
    const access = rows[0]!;
    if (!access.moderator && !access.member) throw ProblemException.forbidden('Only members and the community’s moderators can see its members.');
    return this.page(user, clubId, sql`m.status = 'active'`, query, 'desc', access.moderator);
  }

  async approve(user: Principal, membershipId: string): Promise<MembershipView> {
    return this.decide(user, membershipId, 'active');
  }

  async reject(user: Principal, membershipId: string): Promise<MembershipView> {
    return this.decide(user, membershipId, 'rejected');
  }

  private async decide(user: Principal, membershipId: string, status: 'active' | 'rejected'): Promise<MembershipView> {
    await this.db.transaction(async (tx) => {
      const row = await this.lock(tx, membershipId);
      await this.clubAccess.require(user, row.club_id, 'community.moderate');
      if (row.status !== 'pending') throw ProblemException.conflict('MEMBERSHIP_INVALID_STATE', 'Only pending requests can be decided');
      await tx.execute(sql`
        UPDATE club_memberships SET status = ${status}::membership_status, decided_by = ${user.id}::uuid, decided_at = now(), updated_at = now()
        WHERE id = ${membershipId}::uuid`);
      if (status === 'active') {
        const { rows } = await tx.execute<{ name: string }>(sql`SELECT name FROM clubs WHERE id = ${row.club_id}::uuid`);
        await this.notifications.toUsers(
          tx,
          [row.user_id],
          { type: 'membership.approved', title: rows[0]?.name ?? 'Club', body: 'You are now a member of the community', data: { clubId: row.club_id, membershipId } },
          user.id,
        );
      }
    });
    return this.one(this.db, user, membershipId, true);
  }

  /** The requester withdraws a pending request. */
  async withdraw(user: Principal, membershipId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const row = await this.lock(tx, membershipId);
      if (row.user_id !== user.id) throw ProblemException.notFound('No such membership request.');
      if (row.status !== 'pending') throw ProblemException.conflict('MEMBERSHIP_INVALID_STATE', 'Only pending requests can be withdrawn');
      await tx.execute(sql`UPDATE club_memberships SET status = 'withdrawn', decided_at = now(), updated_at = now() WHERE id = ${membershipId}::uuid`);
    });
  }

  /** A member leaves (`left`), or the community's moderators remove them (`removed`). */
  async removeMember(user: Principal, clubId: string, userId: string): Promise<void> {
    if (userId !== user.id) await this.clubAccess.require(user, clubId, 'community.moderate');
    const { rows } = await this.db.execute(sql`
      UPDATE club_memberships SET status = ${userId === user.id ? 'left' : 'removed'}::membership_status,
             decided_by = ${user.id}::uuid, decided_at = now(), updated_at = now()
      WHERE club_id = ${clubId}::uuid AND user_id = ${userId}::uuid AND status = 'active' RETURNING id`);
    if (rows.length === 0) throw ProblemException.notFound('No such member.');
  }

  // -------------------------------------------------------------- helpers

  private async lock(executor: DbExecutor, membershipId: string) {
    const { rows } = await executor.execute<{ club_id: string; user_id: string; status: string }>(
      sql`SELECT club_id, user_id, status FROM club_memberships WHERE id = ${membershipId}::uuid FOR UPDATE`,
    );
    if (!rows[0]) throw ProblemException.notFound('No such membership request.');
    return rows[0];
  }

  private async page(user: Principal, clubId: string, where: SQL, query: PageQuery, direction: 'asc' | 'desc', staffView: boolean): Promise<MembershipPage> {
    const scope = { club: clubId, where: direction };
    const conditions: SQL[] = [sql`m.club_id = ${clubId}::uuid`, where];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(direction === 'asc' ? sql`(m.created_at, m.id) > (${after.at}::timestamptz, ${after.id}::uuid)` : sql`(m.created_at, m.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const order = direction === 'asc' ? sql`m.created_at ASC, m.id ASC` : sql`m.created_at DESC, m.id DESC`;
    const { rows } = await this.db.execute<MembershipRow>(sql`
      SELECT ${COLUMNS(user.id, staffView)} FROM club_memberships m WHERE ${sql.join(conditions, sql` AND `)} ORDER BY ${order} LIMIT ${query.limit + 1}`);
    // Members a member cannot see (a block either way, a suspended account) are left out of their list.
    const hasMore = rows.length > query.limit;
    const window = rows.slice(0, query.limit);
    const page = staffView ? window : window.filter((r) => r.visible);
    const last = window.at(-1);
    return {
      data: await this.views(page),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  private async one(executor: DbExecutor, user: Principal, membershipId: string, staffView: boolean): Promise<MembershipView> {
    const { rows } = await executor.execute<MembershipRow>(sql`SELECT ${COLUMNS(user.id, staffView)} FROM club_memberships m WHERE m.id = ${membershipId}::uuid`);
    return (await this.views(rows))[0]!;
  }

  private async views(rows: MembershipRow[]): Promise<MembershipView[]> {
    const people = await this.posts.people(rows.filter((r) => r.visible).map((r) => r.user_id));
    return rows.map((r) => ({
      id: r.id,
      clubId: r.club_id,
      person: r.visible ? (people.get(r.user_id) ?? null) : null,
      status: r.status,
      createdAt: new Date(r.created_ms).toISOString(),
      decidedAt: r.decided_ms === null ? null : new Date(r.decided_ms).toISOString(),
    }));
  }
}
