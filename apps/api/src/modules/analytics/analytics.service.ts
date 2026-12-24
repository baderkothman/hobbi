import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { ActivityStatsPage, ActivityStatsQuery, AnalyticsQuery, BookingStats, ClubOverview, FollowerStats, ParticipantStats } from '@hobbi/validation';
import type { ClubPermission } from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess, type ClubContext } from '../clubs/club-access.service.js';

/** UTC day bounds of a range (Q-58): `[from 00:00, to + 1 day 00:00)`. */
export function bounds(query: { from: string; to: string }): { start: SQL; end: SQL } {
  return {
    start: sql`(${query.from}::date::timestamp AT TIME ZONE 'UTC')`,
    end: sql`((${query.to}::date + 1)::timestamp AT TIME ZONE 'UTC')`,
  };
}

const rate = (numerator: number, denominator: number) => (denominator > 0 ? Math.round((numerator / denominator) * 1000) / 1000 : null);

/**
 * BR-CMP-1-style gate for analytics and exports (Q-07): the permission, plus an active
 * subscription. Suspended clubs keep read access to their own figures (BR-CLB-9 pattern, Q-59).
 */
export async function requireInsights(db: Database, clubAccess: ClubAccess, user: Principal, clubId: string, permission: ClubPermission): Promise<ClubContext> {
  const context = await clubAccess.require(user, clubId, permission);
  const { rows } = await db.execute(sql`SELECT 1 FROM club_subscriptions WHERE club_id = ${clubId}::uuid AND status = 'active'`);
  if (rows.length === 0) {
    throw ProblemException.businessRule('SUBSCRIPTION_REQUIRED', 'Active subscription required', 'Analytics and exports need an active Hobbi subscription (Q-07).');
  }
  return context;
}

/**
 * Club analytics (M12). Every figure is a count over the club's own records, the same for every
 * staff viewer; nothing personal is returned. Definitions are in the contract and DECISIONS (Q-58).
 */
@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly clubAccess: ClubAccess,
    private readonly cursors: Cursors,
  ) {}

  private club = (clubId: string) => sql`${clubId}::uuid`;

  /** Booking counts by event time: created, and each status change recorded in `booking_events`. */
  private async bookingCounts(clubId: string, start: SQL, end: SQL) {
    const { rows } = await this.db.execute<Record<string, number>>(sql`
      SELECT
        (SELECT count(*)::int FROM bookings b JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
          WHERE a.club_id = ${this.club(clubId)} AND b.created_at >= ${start} AND b.created_at < ${end}) AS requested,
        count(*) FILTER (WHERE e.to_status = 'approved')::int AS approved,
        count(*) FILTER (WHERE e.to_status = 'rejected')::int AS rejected,
        count(*) FILTER (WHERE e.to_status = 'cancelled' AND e.actor = 'explorer')::int AS cancelled_by_explorer,
        count(*) FILTER (WHERE e.to_status = 'cancelled' AND e.actor = 'club')::int AS cancelled_by_club,
        count(*) FILTER (WHERE e.to_status = 'cancelled' AND e.actor = 'system')::int AS cancelled_by_system,
        count(*) FILTER (WHERE e.to_status = 'expired')::int AS expired
      FROM booking_events e JOIN bookings b ON b.id = e.booking_id JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
      WHERE a.club_id = ${this.club(clubId)} AND e.created_at >= ${start} AND e.created_at < ${end}`);
    const r = rows[0]!;
    return {
      requested: r.requested!,
      approved: r.approved!,
      rejected: r.rejected!,
      cancelledByExplorer: r.cancelled_by_explorer!,
      cancelledByClub: r.cancelled_by_club!,
      cancelledBySystem: r.cancelled_by_system!,
      expired: r.expired!,
    };
  }

  /** Attendance and participants of the club's sessions (not cancelled) that start in the range. */
  private async participation(clubId: string, start: SQL, end: SQL) {
    const inRange = sql`a.club_id = ${this.club(clubId)} AND s.status <> 'cancelled' AND s.starts_at >= ${start} AND s.starts_at < ${end}`;
    const { rows } = await this.db.execute<Record<string, number>>(sql`
      WITH approved AS (
        SELECT b.id, b.explorer_id FROM bookings b JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
        WHERE ${inRange} AND b.status = 'approved'
      ), per_person AS (SELECT explorer_id, count(*) AS n FROM approved GROUP BY explorer_id),
      first_ever AS (
        SELECT b.explorer_id, min(s.starts_at) AS first_start FROM bookings b JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
        WHERE a.club_id = ${this.club(clubId)} AND b.status = 'approved' AND s.status <> 'cancelled' GROUP BY b.explorer_id
      )
      SELECT
        (SELECT count(*)::int FROM per_person) AS unique_people,
        (SELECT count(*)::int FROM per_person WHERE n >= 2) AS repeat_people,
        (SELECT count(*)::int FROM per_person p JOIN first_ever f ON f.explorer_id = p.explorer_id WHERE f.first_start >= ${start} AND f.first_start < ${end}) AS new_people,
        (SELECT count(*)::int FROM attendance_records ar JOIN approved ap ON ap.id = ar.booking_id WHERE ar.status = 'present') AS present,
        (SELECT count(*)::int FROM attendance_records ar JOIN approved ap ON ap.id = ar.booking_id WHERE ar.status = 'absent') AS absent,
        (SELECT count(*)::int FROM attendance_records ar JOIN approved ap ON ap.id = ar.booking_id WHERE ar.status = 'excused') AS excused`);
    const r = rows[0]!;
    return {
      unique: r.unique_people!,
      repeat: r.repeat_people!,
      new: r.new_people!,
      attendance: { present: r.present!, absent: r.absent!, excused: r.excused!, rate: rate(r.present!, r.present! + r.absent!) },
    };
  }

  async overview(user: Principal, clubId: string, query: AnalyticsQuery): Promise<ClubOverview> {
    await requireInsights(this.db, this.clubAccess, user, clubId, 'analytics.view');
    const { start, end } = bounds(query);
    const [bookings, participation, other] = await Promise.all([
      this.bookingCounts(clubId, start, end),
      this.participation(clubId, start, end),
      this.db.execute<Record<string, number | null>>(sql`
        SELECT
          (SELECT count(*)::int FROM activity_sessions s JOIN activities a ON a.id = s.activity_id
            WHERE a.club_id = ${this.club(clubId)} AND s.status <> 'cancelled' AND s.starts_at >= ${start} AND s.starts_at < ${end}) AS scheduled,
          (SELECT count(*)::int FROM activity_sessions s JOIN activities a ON a.id = s.activity_id
            WHERE a.club_id = ${this.club(clubId)} AND s.status = 'cancelled' AND s.starts_at >= ${start} AND s.starts_at < ${end}) AS cancelled,
          (SELECT coalesce(sum(s.capacity), 0)::int FROM activity_sessions s JOIN activities a ON a.id = s.activity_id
            WHERE a.club_id = ${this.club(clubId)} AND s.status <> 'cancelled' AND s.starts_at >= ${start} AND s.starts_at < ${end}) AS seats,
          (SELECT count(*)::int FROM bookings b JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
            WHERE a.club_id = ${this.club(clubId)} AND s.status <> 'cancelled' AND s.starts_at >= ${start} AND s.starts_at < ${end} AND b.status = 'approved') AS filled,
          (SELECT count(*)::int FROM club_follows f WHERE f.club_id = ${this.club(clubId)}) AS followers,
          (SELECT count(*)::int FROM club_follows f WHERE f.club_id = ${this.club(clubId)} AND f.created_at >= ${start} AND f.created_at < ${end}) AS new_followers,
          (SELECT count(*)::int FROM club_memberships m WHERE m.club_id = ${this.club(clubId)} AND m.status = 'active') AS members,
          (SELECT count(*)::int FROM reviews r WHERE r.club_id = ${this.club(clubId)} AND r.status = 'active' AND r.created_at >= ${start} AND r.created_at < ${end}
            AND EXISTS (SELECT 1 FROM users ru WHERE ru.id = r.author_user_id AND ru.status <> 'suspended')) AS review_count,
          (SELECT round(avg(r.rating)::numeric, 1)::float8 FROM reviews r WHERE r.club_id = ${this.club(clubId)} AND r.status = 'active' AND r.created_at >= ${start} AND r.created_at < ${end}
            AND EXISTS (SELECT 1 FROM users ru WHERE ru.id = r.author_user_id AND ru.status <> 'suspended')) AS review_average,
          (SELECT count(*)::int FROM campaigns c WHERE c.club_id = ${this.club(clubId)} AND c.status = 'sent' AND c.sent_at >= ${start} AND c.sent_at < ${end}) AS campaigns`),
    ]);
    const o = other.rows[0]!;
    const n = (key: string) => (o[key] as number) ?? 0;
    return {
      from: query.from,
      to: query.to,
      bookings,
      sessions: { scheduled: n('scheduled'), cancelled: n('cancelled'), seats: n('seats'), seatsFilled: n('filled'), fillRate: rate(n('filled'), n('seats')) },
      attendance: participation.attendance,
      participants: { unique: participation.unique, repeat: participation.repeat },
      followers: { total: n('followers'), newInRange: n('new_followers') },
      members: n('members'),
      reviews: { count: n('review_count'), average: (o.review_average as number | null) ?? null },
      campaignsSent: n('campaigns'),
    };
  }

  /** The booking counts of each UTC day in the range. */
  async bookingStats(user: Principal, clubId: string, query: AnalyticsQuery): Promise<BookingStats> {
    await requireInsights(this.db, this.clubAccess, user, clubId, 'analytics.view');
    const { start, end } = bounds(query);
    const { rows } = await this.db.execute<Record<string, number | string>>(sql`
      WITH days AS (SELECT generate_series(${query.from}::date, ${query.to}::date, interval '1 day')::date AS day),
      requested AS (
        SELECT (b.created_at AT TIME ZONE 'UTC')::date AS day, count(*)::int AS n
        FROM bookings b JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
        WHERE a.club_id = ${this.club(clubId)} AND b.created_at >= ${start} AND b.created_at < ${end} GROUP BY 1
      ),
      changes AS (
        SELECT (e.created_at AT TIME ZONE 'UTC')::date AS day,
               count(*) FILTER (WHERE e.to_status = 'approved')::int AS approved,
               count(*) FILTER (WHERE e.to_status = 'rejected')::int AS rejected,
               count(*) FILTER (WHERE e.to_status = 'cancelled' AND e.actor = 'explorer')::int AS cancelled_by_explorer,
               count(*) FILTER (WHERE e.to_status = 'cancelled' AND e.actor = 'club')::int AS cancelled_by_club,
               count(*) FILTER (WHERE e.to_status = 'cancelled' AND e.actor = 'system')::int AS cancelled_by_system,
               count(*) FILTER (WHERE e.to_status = 'expired')::int AS expired
        FROM booking_events e JOIN bookings b ON b.id = e.booking_id JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
        WHERE a.club_id = ${this.club(clubId)} AND e.created_at >= ${start} AND e.created_at < ${end} GROUP BY 1
      )
      SELECT to_char(d.day, 'YYYY-MM-DD') AS date, coalesce(q.n, 0) AS requested,
             coalesce(c.approved, 0) AS approved, coalesce(c.rejected, 0) AS rejected, coalesce(c.cancelled_by_explorer, 0) AS cancelled_by_explorer,
             coalesce(c.cancelled_by_club, 0) AS cancelled_by_club, coalesce(c.cancelled_by_system, 0) AS cancelled_by_system, coalesce(c.expired, 0) AS expired
      FROM days d LEFT JOIN requested q USING (day) LEFT JOIN changes c USING (day) ORDER BY d.day`);
    return {
      from: query.from,
      to: query.to,
      days: rows.map((r) => ({
        date: r.date as string,
        requested: r.requested as number,
        approved: r.approved as number,
        rejected: r.rejected as number,
        cancelledByExplorer: r.cancelled_by_explorer as number,
        cancelledByClub: r.cancelled_by_club as number,
        cancelledBySystem: r.cancelled_by_system as number,
        expired: r.expired as number,
      })),
    };
  }

  /** Per activity, newest first: sessions, seats and fill in the range, and its active reviews. */
  async activityStats(user: Principal, clubId: string, query: ActivityStatsQuery): Promise<ActivityStatsPage> {
    await requireInsights(this.db, this.clubAccess, user, clubId, 'analytics.view');
    const { start, end } = bounds(query);
    const scope = { club: clubId, from: query.from, to: query.to };
    const conditions: SQL[] = [sql`a.club_id = ${this.club(clubId)}`];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(a.created_at, a.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const { rows } = await this.db.execute<{
      id: string;
      title: string;
      status: ActivityStatsPage['data'][number]['status'];
      sessions: number;
      seats: number;
      filled: number;
      review_count: number;
      average: number | null;
      at: string;
    }>(sql`
      SELECT a.id, a.title, a.status, a.created_at::text AS at,
             (SELECT count(*)::int FROM activity_sessions s WHERE s.activity_id = a.id AND s.status <> 'cancelled' AND s.starts_at >= ${start} AND s.starts_at < ${end}) AS sessions,
             (SELECT coalesce(sum(s.capacity), 0)::int FROM activity_sessions s WHERE s.activity_id = a.id AND s.status <> 'cancelled' AND s.starts_at >= ${start} AND s.starts_at < ${end}) AS seats,
             (SELECT count(*)::int FROM bookings b JOIN activity_sessions s ON s.id = b.session_id
               WHERE s.activity_id = a.id AND s.status <> 'cancelled' AND s.starts_at >= ${start} AND s.starts_at < ${end} AND b.status = 'approved') AS filled,
             (SELECT count(*)::int FROM reviews r WHERE r.activity_id = a.id AND r.status = 'active'
               AND EXISTS (SELECT 1 FROM users ru WHERE ru.id = r.author_user_id AND ru.status <> 'suspended')) AS review_count,
             (SELECT round(avg(r.rating)::numeric, 1)::float8 FROM reviews r WHERE r.activity_id = a.id AND r.status = 'active'
               AND EXISTS (SELECT 1 FROM users ru WHERE ru.id = r.author_user_id AND ru.status <> 'suspended')) AS average
      FROM activities a WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY a.created_at DESC, a.id DESC LIMIT ${query.limit + 1}`);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      from: query.from,
      to: query.to,
      data: page.map((r) => ({
        activityId: r.id,
        title: r.title,
        status: r.status,
        sessions: r.sessions,
        seats: r.seats,
        seatsFilled: r.filled,
        fillRate: rate(r.filled, r.seats),
        reviewCount: r.review_count,
        averageRating: r.average,
      })),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  async participantStats(user: Principal, clubId: string, query: AnalyticsQuery): Promise<ParticipantStats> {
    await requireInsights(this.db, this.clubAccess, user, clubId, 'analytics.view');
    const { start, end } = bounds(query);
    const p = await this.participation(clubId, start, end);
    return { from: query.from, to: query.to, unique: p.unique, repeat: p.repeat, new: p.new, returning: p.unique - p.new, attendance: p.attendance };
  }

  async followerStats(user: Principal, clubId: string, query: AnalyticsQuery): Promise<FollowerStats> {
    await requireInsights(this.db, this.clubAccess, user, clubId, 'analytics.view');
    const { start, end } = bounds(query);
    const [{ rows: totals }, { rows: days }] = await Promise.all([
      this.db.execute<{ total: number; muted: number; fresh: number }>(sql`
        SELECT count(*)::int AS total, count(*) FILTER (WHERE f.muted)::int AS muted,
               count(*) FILTER (WHERE f.created_at >= ${start} AND f.created_at < ${end})::int AS fresh
        FROM club_follows f WHERE f.club_id = ${this.club(clubId)}`),
      this.db.execute<{ date: string; n: number }>(sql`
        WITH days AS (SELECT generate_series(${query.from}::date, ${query.to}::date, interval '1 day')::date AS day),
        fresh AS (SELECT (f.created_at AT TIME ZONE 'UTC')::date AS day, count(*)::int AS n FROM club_follows f
                  WHERE f.club_id = ${this.club(clubId)} AND f.created_at >= ${start} AND f.created_at < ${end} GROUP BY 1)
        SELECT to_char(d.day, 'YYYY-MM-DD') AS date, coalesce(fresh.n, 0) AS n FROM days d LEFT JOIN fresh USING (day) ORDER BY d.day`),
    ]);
    const t = totals[0]!;
    return { from: query.from, to: query.to, total: t.total, muted: t.muted, newInRange: t.fresh, days: days.map((d) => ({ date: d.date, newFollowers: d.n })) };
  }
}
