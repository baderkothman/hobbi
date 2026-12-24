import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { AdminDashboard, AuditLogPage, AuditLogsQuery, PlatformStats, PlatformStatsQuery } from '@hobbi/validation';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';

interface AuditRow extends Record<string, unknown> {
  id: string;
  actor_user_id: string | null;
  actor_role: string;
  action: string;
  target_type: string;
  target_id: string | null;
  club_id: string | null;
  metadata: Record<string, unknown> | null;
  request_id: string | null;
  created_ms: number;
  at: string;
}

/**
 * Read-only platform views (M13): the dashboard, daily statistics and the audit log. Only what
 * exists is counted. Admin accounts are never
 * counted as users.
 */
@Injectable()
export class AdminInsightsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly cursors: Cursors,
  ) {}

  async dashboard(): Promise<AdminDashboard> {
    const { rows } = await this.db.execute<Record<string, number>>(sql`
      SELECT
        (SELECT count(*)::int FROM reports WHERE status = 'escalated' OR (status = 'open' AND club_id IS NULL)) AS reports,
        (SELECT count(*)::int FROM moderation_cases WHERE status = 'open') AS moderation_open,
        (SELECT count(*)::int FROM moderation_cases WHERE status = 'escalated') AS moderation_escalated,
        (SELECT count(*)::int FROM club_verification_requests WHERE status IN ('submitted', 'needs_info')) AS verification_requests,
        (SELECT count(*)::int FROM users WHERE account_type = 'explorer' AND status <> 'deleted') AS explorers,
        (SELECT count(*)::int FROM users WHERE account_type = 'club' AND status <> 'deleted') AS club_accounts,
        (SELECT count(*)::int FROM users WHERE account_type <> 'admin' AND status = 'suspended') AS suspended_users,
        (SELECT count(*)::int FROM clubs WHERE deleted_at IS NULL) AS clubs,
        (SELECT count(*)::int FROM clubs WHERE deleted_at IS NULL AND verification_status = 'verified') AS verified_clubs,
        (SELECT count(*)::int FROM clubs WHERE deleted_at IS NULL AND status = 'suspended') AS suspended_clubs,
        (SELECT count(*)::int FROM activities WHERE status = 'published') AS published_activities,
        (SELECT count(*)::int FROM activity_sessions WHERE status = 'scheduled' AND starts_at > now()) AS upcoming_sessions,
        (SELECT count(*)::int FROM bookings WHERE created_at > now() - interval '30 days') AS bookings_30d,
        (SELECT count(*)::int FROM posts WHERE status = 'active') AS visible_posts,
        (SELECT count(*)::int FROM stories WHERE status = 'active' AND expires_at > now()) AS live_stories,
        (SELECT count(*)::int FROM reviews WHERE status = 'active') AS active_reviews,
        (SELECT count(*)::int FROM campaigns WHERE status = 'sent' AND sent_at > now() - interval '30 days') AS campaigns_30d,
        (SELECT count(*)::int FROM campaigns WHERE status = 'sending') AS campaigns_sending`);
    const r = rows[0]!;
    return {
      queues: {
        reports: r.reports!,
        moderationOpen: r.moderation_open!,
        moderationEscalated: r.moderation_escalated!,
        verificationRequests: r.verification_requests!,
      },
      totals: {
        explorers: r.explorers!,
        clubAccounts: r.club_accounts!,
        suspendedUsers: r.suspended_users!,
        clubs: r.clubs!,
        verifiedClubs: r.verified_clubs!,
        suspendedClubs: r.suspended_clubs!,
        publishedActivities: r.published_activities!,
        upcomingSessions: r.upcoming_sessions!,
        bookingsLast30Days: r.bookings_30d!,
        visiblePosts: r.visible_posts!,
        liveStories: r.live_stories!,
        activeReviews: r.active_reviews!,
        campaignsSentLast30Days: r.campaigns_30d!,
        campaignsSending: r.campaigns_sending!,
      },
      generatedAt: new Date().toISOString(),
    };
  }

  /** One row per UTC day from `from` to `to`, inclusive; days with nothing count zero. */
  async stats(query: PlatformStatsQuery): Promise<PlatformStats> {
    // One grouped scan per table, joined to the day series (not one count per day and table).
    const fromTs = sql`(${query.from}::date::timestamp AT TIME ZONE 'UTC')`;
    const toTs = sql`((${query.to}::date + 1)::timestamp AT TIME ZONE 'UTC')`;
    const daily = (name: string, table: string, where: string) =>
      sql`${sql.raw(name)} AS (SELECT (t.created_at AT TIME ZONE 'UTC')::date AS day, count(*)::int AS n FROM ${sql.raw(table)} t
        WHERE ${sql.raw(where)} AND t.created_at >= ${fromTs} AND t.created_at < ${toTs} GROUP BY 1)`;
    const ctes = sql.join(
      [
        daily('e', 'users', "t.account_type = 'explorer'"),
        daily('ca', 'users', "t.account_type = 'club'"),
        daily('k', 'clubs', 'true'),
        daily('b', 'bookings', 'true'),
        daily('ba', 'booking_events', "t.to_status = 'approved'"),
        daily('m', 'messages', 'true'),
        daily('r', 'reports', 'true'),
        daily('rv', 'reviews', 'true'),
      ],
      sql`, `,
    );
    const { rows } = await this.db.execute<Record<string, number | string>>(sql`
      WITH ${ctes}, days AS (SELECT generate_series(${query.from}::date, ${query.to}::date, interval '1 day')::date AS day)
      SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
             coalesce(e.n, 0) AS new_explorers, coalesce(ca.n, 0) AS new_club_accounts, coalesce(k.n, 0) AS new_clubs,
             coalesce(b.n, 0) AS bookings_requested, coalesce(ba.n, 0) AS bookings_approved,
             coalesce(m.n, 0) AS messages_sent, coalesce(r.n, 0) AS reports_filed, coalesce(rv.n, 0) AS reviews_posted
      FROM days d
      LEFT JOIN e USING (day) LEFT JOIN ca USING (day) LEFT JOIN k USING (day) LEFT JOIN b USING (day)
      LEFT JOIN ba USING (day) LEFT JOIN m USING (day) LEFT JOIN r USING (day) LEFT JOIN rv USING (day)
      ORDER BY d.day`);
    return {
      from: query.from,
      to: query.to,
      days: rows.map((r) => ({
        date: r.date as string,
        newExplorers: r.new_explorers as number,
        newClubAccounts: r.new_club_accounts as number,
        newClubs: r.new_clubs as number,
        bookingsRequested: r.bookings_requested as number,
        bookingsApproved: r.bookings_approved as number,
        messagesSent: r.messages_sent as number,
        reportsFiled: r.reports_filed as number,
        reviewsPosted: r.reviews_posted as number,
      })),
    };
  }

  /** Newest first. Every filter is exact; `from` is inclusive and `to` exclusive. */
  async auditLogs(query: AuditLogsQuery): Promise<AuditLogPage> {
    const scope = {
      actor: query.actorUserId ?? null,
      targetType: query.targetType ?? null,
      targetId: query.targetId ?? null,
      action: query.action ?? null,
      from: query.from ?? null,
      to: query.to ?? null,
    };
    const conditions: SQL[] = [sql`true`];
    if (query.actorUserId) conditions.push(sql`l.actor_user_id = ${query.actorUserId}::uuid`);
    if (query.targetType) conditions.push(sql`l.target_type = ${query.targetType}`);
    if (query.targetId) conditions.push(sql`l.target_id = ${query.targetId}::uuid`);
    if (query.action) conditions.push(sql`l.action = ${query.action}`);
    if (query.from) conditions.push(sql`l.created_at >= ${query.from}::timestamptz`);
    if (query.to) conditions.push(sql`l.created_at < ${query.to}::timestamptz`);
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(l.created_at, l.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const { rows } = await this.db.execute<AuditRow>(sql`
      SELECT l.id, l.actor_user_id, l.actor_role, l.action, l.target_type, l.target_id, l.club_id, l.metadata, l.request_id,
             (extract(epoch FROM l.created_at) * 1000)::float8 AS created_ms, l.created_at::text AS at
      FROM audit_logs l WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY l.created_at DESC, l.id DESC LIMIT ${query.limit + 1}`);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map((r) => ({
        id: r.id,
        actor: { userId: r.actor_user_id, role: r.actor_role },
        action: r.action,
        targetType: r.target_type,
        targetId: r.target_id,
        clubId: r.club_id,
        metadata: r.metadata,
        requestId: r.request_id,
        createdAt: new Date(r.created_ms).toISOString(),
      })),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }
}
