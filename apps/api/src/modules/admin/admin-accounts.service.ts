import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { SessionService } from '@nestjs/authentication';
import { Mailer } from '@nestjs/mail';
import { sql, type SQL } from 'drizzle-orm';
import type {
  AdminClubPage,
  AdminClubsQuery,
  AdminClubSummary,
  AdminClubView,
  AdminUserPage,
  AdminUsersQuery,
  AdminUserSummary,
  AdminUserView,
} from '@hobbi/validation';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database, type Transaction } from '../../database/database.module.js';
import { NativeSessions } from '../auth/native-sessions.js';
import type { Principal } from '../auth/principal.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';

/** Work to run after the admin's transaction commits: revocations, emails, socket events. */
export type AfterCommit = () => Promise<void>;

const ms = (column: string) => sql.raw(`(extract(epoch FROM ${column}) * 1000)::float8`);
const iso = (value: number | null) => (value === null ? null : new Date(value).toISOString());
/** `ILIKE` pattern for a search term, with its wildcards escaped. */
export const contains = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

interface UserRow extends Record<string, unknown> {
  id: string;
  email: string;
  account_type: AdminUserSummary['accountType'];
  status: AdminUserSummary['status'];
  display_name: string;
  username: string | null;
  created_ms: number;
  suspended_ms: number | null;
  at: string;
}

interface ClubRow extends Record<string, unknown> {
  id: string;
  slug: string;
  name: string;
  status: AdminClubSummary['status'];
  verification_status: AdminClubSummary['verificationStatus'];
  subscription_status: AdminClubSummary['subscriptionStatus'];
  created_ms: number;
  suspended_ms: number | null;
  at: string;
}

const USER_COLUMNS = sql`u.id, u.email, u.account_type, u.status, p.display_name, p.username,
  ${ms('u.created_at')} AS created_ms, ${ms('u.suspended_at')} AS suspended_ms, u.created_at::text AS at`;
const CLUB_COLUMNS = sql`k.id, k.slug, k.name, k.status, k.verification_status, s.status AS subscription_status,
  ${ms('k.created_at')} AS created_ms, ${ms('k.suspended_at')} AS suspended_ms, k.created_at::text AS at`;

function toUserSummary(r: UserRow): AdminUserSummary {
  return {
    id: r.id,
    email: r.email,
    accountType: r.account_type,
    status: r.status,
    displayName: r.display_name,
    username: r.username,
    createdAt: new Date(r.created_ms).toISOString(),
    suspendedAt: iso(r.suspended_ms),
  };
}

function toClubSummary(r: ClubRow): AdminClubSummary {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    status: r.status,
    verificationStatus: r.verification_status,
    subscriptionStatus: r.subscription_status ?? null,
    createdAt: new Date(r.created_ms).toISOString(),
    suspendedAt: iso(r.suspended_ms),
  };
}

/**
 * Users and clubs for platform admins (M13). Suspension and restore change the status and write
 * the audit record in one transaction (BR-ADM-2); revoking sign-ins, disconnecting sockets and
 * telling the affected party (Q-37) follow the commit, and their failures are logged, never
 * turned into an error for an action that already happened.
 */
@Injectable()
export class AdminAccountsService {
  private readonly logger = new Logger(AdminAccountsService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly cursors: Cursors,
    private readonly audit: AuditLogService,
    private readonly sessions: SessionService,
    private readonly nativeSessions: NativeSessions,
    private readonly realtime: RealtimeService,
    private readonly notifications: NotificationsService,
    private readonly mailer: Mailer,
  ) {}

  // ------------------------------------------------------------------ users

  async listUsers(query: AdminUsersQuery): Promise<AdminUserPage> {
    const scope = { accountType: query.accountType ?? null, status: query.status ?? null, q: query.q ?? null };
    const conditions: SQL[] = [sql`true`];
    if (query.accountType) conditions.push(sql`u.account_type = ${query.accountType}::account_type`);
    if (query.status) conditions.push(sql`u.status = ${query.status}::user_status`);
    if (query.q) conditions.push(sql`(u.email ILIKE ${contains(query.q)} OR p.display_name ILIKE ${contains(query.q)})`);
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(u.created_at, u.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const { rows } = await this.db.execute<UserRow>(sql`
      SELECT ${USER_COLUMNS} FROM users u JOIN user_profiles p ON p.user_id = u.id
      WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY u.created_at DESC, u.id DESC LIMIT ${query.limit + 1}`);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map(toUserSummary),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  /** The full record with contact details. Each view is audit-logged (RBAC: PII view). */
  async getUser(admin: Principal, userId: string, requestId?: string): Promise<AdminUserView> {
    const view = await this.userView(userId);
    await this.audit.record(this.db, { actor: admin, action: 'admin.user.viewed', targetType: 'user', targetId: userId, requestId });
    return view;
  }

  async userView(userId: string): Promise<AdminUserView> {
    const { rows } = await this.db.execute<
      UserRow & {
        phone: string | null;
        date_of_birth: string | null;
        city: string | null;
        bio: string | null;
        deletion_ms: number | null;
        booking_count: number;
        open_reports: number;
      }
    >(sql`
      SELECT ${USER_COLUMNS}, p.phone, p.date_of_birth::text AS date_of_birth, p.city, p.bio, ${ms('u.deletion_requested_at')} AS deletion_ms,
             (SELECT count(*)::int FROM bookings b WHERE b.explorer_id = u.id) AS booking_count,
             (SELECT count(*)::int FROM reports r WHERE r.target_type = 'user' AND r.target_id = u.id AND r.status IN ('open', 'escalated')) AS open_reports
      FROM users u JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ${userId}::uuid`);
    const row = rows[0];
    if (!row) throw ProblemException.notFound('No such user.');
    const { rows: staff } = await this.db.execute<{ club_id: string; name: string; role: 'owner' | 'manager' }>(sql`
      SELECT cs.club_id, k.name, cs.role FROM club_staff cs JOIN clubs k ON k.id = cs.club_id
      WHERE cs.user_id = ${userId}::uuid ORDER BY cs.role, k.name`);
    return {
      ...toUserSummary(row),
      phone: row.phone,
      dateOfBirth: row.date_of_birth,
      city: row.city,
      bio: row.bio,
      deletionRequestedAt: iso(row.deletion_ms),
      staffOf: staff.map((s) => ({ clubId: s.club_id, name: s.name, role: s.role })),
      bookingCount: row.booking_count,
      openReportsAgainst: row.open_reports,
    };
  }

  async suspendUser(admin: Principal, userId: string, reason: string, requestId?: string): Promise<AdminUserView> {
    const after = await this.db.transaction((tx) => this.suspendUserIn(tx, admin, userId, reason, requestId));
    await this.runAfterCommit(after);
    return this.userView(userId);
  }

  /**
   * BR-ACC-7 inside the caller's transaction. Admins cannot be suspended (BR-ADM-5), nor deleted
   * accounts. An account awaiting deletion can be: its deletion waits until it is restored.
   * Bookings are kept (Q-39). Returns what runs after commit.
   */
  async suspendUserIn(tx: Transaction, admin: Principal, userId: string, reason: string, requestId?: string): Promise<AfterCommit[]> {
    const { rows } = await tx.execute<{ account_type: string; status: string; email: string; display_name: string }>(sql`
      SELECT u.account_type, u.status, u.email, p.display_name FROM users u JOIN user_profiles p ON p.user_id = u.id
      WHERE u.id = ${userId}::uuid FOR UPDATE OF u`);
    const target = rows[0];
    if (!target || target.status === 'deleted') throw ProblemException.notFound('No such user.');
    if (target.account_type === 'admin') {
      throw new ProblemException({
        status: HttpStatus.FORBIDDEN,
        code: 'CANNOT_SUSPEND_ADMIN',
        title: 'Admins cannot be suspended',
        detail: 'Admin accounts are managed internally (BR-ADM-5, Q-15).',
      });
    }
    if (target.status === 'suspended') throw ProblemException.conflict('USER_INVALID_STATE', 'Already suspended');
    await tx.execute(sql`UPDATE users SET status = 'suspended', suspended_at = now(), updated_at = now() WHERE id = ${userId}::uuid`);
    await this.audit.record(tx, {
      actor: admin,
      action: 'admin.user.suspended',
      targetType: 'user',
      targetId: userId,
      metadata: { reason, previousStatus: target.status },
      requestId,
    });
    return [
      async () => {
        await this.sessions.revokeAll(userId);
        await this.nativeSessions.revokeAllExcept(userId);
      },
      () => this.realtime.disconnectUser(userId, 'suspended'),
      async () => {
        await this.mailer.send({
          to: target.email,
          subject: 'Your Hobbi account has been suspended',
          text: [
            `Hello ${target.display_name},`,
            '',
            'Your Hobbi account has been suspended, so you cannot sign in for now.',
            `Reason: ${reason}`,
            '',
            'If you think this is a mistake, reply to this email.',
          ].join('\n'),
        });
      },
    ];
  }

  /** Back to `active`, or to `pending_deletion` when the person had asked for deletion before. */
  async restoreUser(admin: Principal, userId: string, reason: string, requestId?: string): Promise<AdminUserView> {
    const after = await this.db.transaction(async (tx): Promise<AfterCommit[]> => {
      const { rows } = await tx.execute<{ status: string; email: string; display_name: string; deletion_requested: boolean }>(sql`
        SELECT u.status, u.email, p.display_name, u.deletion_requested_at IS NOT NULL AS deletion_requested
        FROM users u JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ${userId}::uuid FOR UPDATE OF u`);
      const target = rows[0];
      if (!target || target.status === 'deleted') throw ProblemException.notFound('No such user.');
      if (target.status !== 'suspended') throw ProblemException.conflict('USER_INVALID_STATE', 'Not suspended');
      const next = target.deletion_requested ? 'pending_deletion' : 'active';
      await tx.execute(sql`UPDATE users SET status = ${next}::user_status, suspended_at = NULL, updated_at = now() WHERE id = ${userId}::uuid`);
      await this.audit.record(tx, { actor: admin, action: 'admin.user.restored', targetType: 'user', targetId: userId, metadata: { reason, status: next }, requestId });
      return [
        async () => {
          await this.mailer.send({
            to: target.email,
            subject: 'Your Hobbi account is active again',
            text: [`Hello ${target.display_name},`, '', 'Your Hobbi account is no longer suspended. You can sign in again.', `Note: ${reason}`].join('\n'),
          });
        },
      ];
    });
    await this.runAfterCommit(after);
    return this.userView(userId);
  }

  // ------------------------------------------------------------------ clubs

  async listClubs(query: AdminClubsQuery): Promise<AdminClubPage> {
    const scope = { status: query.status ?? null, verification: query.verificationStatus ?? null, q: query.q ?? null };
    const conditions: SQL[] = [sql`k.deleted_at IS NULL`];
    if (query.status) conditions.push(sql`k.status = ${query.status}::club_status`);
    if (query.verificationStatus) conditions.push(sql`k.verification_status = ${query.verificationStatus}::verification_status`);
    if (query.q) conditions.push(sql`(k.name ILIKE ${contains(query.q)} OR k.slug ILIKE ${contains(query.q)})`);
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(k.created_at, k.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const { rows } = await this.db.execute<ClubRow>(sql`
      SELECT ${CLUB_COLUMNS} FROM clubs k LEFT JOIN club_subscriptions s ON s.club_id = k.id
      WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY k.created_at DESC, k.id DESC LIMIT ${query.limit + 1}`);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map(toClubSummary),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  async getClub(clubId: string): Promise<AdminClubView> {
    const { rows } = await this.db.execute<
      ClubRow & {
        owner_id: string | null;
        owner_email: string | null;
        owner_name: string | null;
        manager_count: number;
        published: number;
        upcoming: number;
        open_reports: number;
      }
    >(sql`
      SELECT ${CLUB_COLUMNS},
             o.user_id AS owner_id, ou.email AS owner_email, op.display_name AS owner_name,
             (SELECT count(*)::int FROM club_staff m WHERE m.club_id = k.id AND m.role = 'manager') AS manager_count,
             (SELECT count(*)::int FROM activities a WHERE a.club_id = k.id AND a.status = 'published') AS published,
             (SELECT count(*)::int FROM activity_sessions x JOIN activities a ON a.id = x.activity_id
               WHERE a.club_id = k.id AND x.status = 'scheduled' AND x.starts_at > now()) AS upcoming,
             (SELECT count(*)::int FROM reports r WHERE r.status IN ('open', 'escalated') AND (
                (r.target_type = 'club' AND r.target_id = k.id)
                OR (r.target_type = 'activity' AND r.target_id IN (SELECT a.id FROM activities a WHERE a.club_id = k.id))
                OR (r.target_type = 'media' AND r.target_id IN (SELECT m.id FROM media m WHERE m.owner_club_id = k.id))
                OR (r.target_type = 'message' AND r.target_id IN (SELECT g.id FROM messages g WHERE g.sender_club_id = k.id)))) AS open_reports
      FROM clubs k
      LEFT JOIN club_subscriptions s ON s.club_id = k.id
      LEFT JOIN club_staff o ON o.club_id = k.id AND o.role = 'owner'
      LEFT JOIN users ou ON ou.id = o.user_id
      LEFT JOIN user_profiles op ON op.user_id = o.user_id
      WHERE k.id = ${clubId}::uuid AND k.deleted_at IS NULL`);
    const row = rows[0];
    if (!row) throw ProblemException.notFound('No such club.');
    return {
      ...toClubSummary(row),
      owner: row.owner_id ? { id: row.owner_id, email: row.owner_email!, displayName: row.owner_name! } : null,
      managerCount: row.manager_count,
      publishedActivityCount: row.published,
      upcomingSessionCount: row.upcoming,
      openReportsAgainst: row.open_reports,
    };
  }

  async suspendClub(admin: Principal, clubId: string, reason: string, requestId?: string): Promise<AdminClubView> {
    await this.db.transaction((tx) => this.suspendClubIn(tx, admin, clubId, reason, requestId));
    return this.getClub(clubId);
  }

  /**
   * BR-CLB-9 inside the caller's transaction: hidden from discovery, not bookable, no publishing or
   * campaigns (those paths already check the status). Existing bookings remain; every staff member
   * is notified (Q-37).
   */
  async suspendClubIn(tx: Transaction, admin: Principal, clubId: string, reason: string, requestId?: string): Promise<void> {
    const name = await this.lockClub(tx, clubId, 'active');
    await tx.execute(sql`UPDATE clubs SET status = 'suspended', suspended_at = now(), updated_at = now() WHERE id = ${clubId}::uuid`);
    await this.audit.record(tx, { actor: admin, action: 'admin.club.suspended', targetType: 'club', targetId: clubId, clubId, metadata: { reason }, requestId });
    await this.notifications.toUsers(
      tx,
      await this.staffOf(tx, clubId),
      { type: 'club.suspended', title: name, body: `Suspended by Hobbi: ${reason}`, data: { clubId } },
      admin.id,
    );
  }

  async restoreClub(admin: Principal, clubId: string, reason: string, requestId?: string): Promise<AdminClubView> {
    await this.db.transaction(async (tx) => {
      const name = await this.lockClub(tx, clubId, 'suspended');
      await tx.execute(sql`UPDATE clubs SET status = 'active', suspended_at = NULL, updated_at = now() WHERE id = ${clubId}::uuid`);
      await this.audit.record(tx, { actor: admin, action: 'admin.club.restored', targetType: 'club', targetId: clubId, clubId, metadata: { reason }, requestId });
      await this.notifications.toUsers(
        tx,
        await this.staffOf(tx, clubId),
        { type: 'club.restored', title: name, body: 'Your club is active again on Hobbi.', data: { clubId } },
        admin.id,
      );
    });
    return this.getClub(clubId);
  }

  private async lockClub(tx: Transaction, clubId: string, expected: 'active' | 'suspended'): Promise<string> {
    const { rows } = await tx.execute<{ status: string; name: string }>(
      sql`SELECT status, name FROM clubs WHERE id = ${clubId}::uuid AND deleted_at IS NULL FOR UPDATE`,
    );
    const club = rows[0];
    if (!club) throw ProblemException.notFound('No such club.');
    if (club.status !== expected) throw ProblemException.conflict('CLUB_INVALID_STATE', expected === 'active' ? 'Already suspended' : 'Not suspended');
    return club.name;
  }

  private async staffOf(tx: Transaction, clubId: string): Promise<string[]> {
    const { rows } = await tx.execute<{ user_id: string }>(sql`SELECT user_id FROM club_staff WHERE club_id = ${clubId}::uuid`);
    return rows.map((r) => r.user_id);
  }

  /** Runs post-commit work one by one; a failure is logged and the rest still run. */
  async runAfterCommit(work: readonly AfterCommit[]): Promise<void> {
    for (const step of work) {
      try {
        await step();
      } catch (error) {
        this.logger.error({ msg: 'post-commit admin step failed' }, error instanceof Error ? error.stack : String(error));
      }
    }
  }
}
