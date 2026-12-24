import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { AnalyticsQuery } from '@hobbi/validation';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import { toCsv } from '../../common/csv/csv.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import type { Principal } from '../auth/principal.js';
import { BookingViews } from '../bookings/booking-views.js';
import { ClubAccess, hasPermission } from '../clubs/club-access.service.js';
import { visiblePerson } from '../social/blocks.service.js';
import { bounds, requireInsights } from './analytics.service.js';

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

/**
 * CSV exports (M12): staff with `exports.download` and an active subscription (Q-07). No email
 * addresses ever. Phone numbers only per BR-BKG-9: the column exists only when the caller also has
 * `bookings.manage`, and a cell is filled only for an approved booking within the disclosure window
 * (Q-17, Q-59). Each file is read and audit-logged in one transaction, so no file leaves without
 * its record and the recorded row count is what was served.
 */
@Injectable()
export class ExportsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly clubAccess: ClubAccess,
    private readonly audit: AuditLogService,
    private readonly bookingViews: BookingViews,
  ) {}

  /** Every booking of the club's sessions that start in the range, in any status. */
  async bookings(user: Principal, clubId: string, query: AnalyticsQuery, requestId?: string): Promise<string> {
    const { staff } = await requireInsights(this.db, this.clubAccess, user, clubId, 'exports.download');
    const withPhone = hasPermission(staff, 'bookings.manage');
    const { start, end } = bounds(query);
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ id: string; status: string; starts_ms: number; ends_ms: number; title: string; name: string; phone: string | null; created_ms: number }>(sql`
        SELECT b.id, b.status, (extract(epoch FROM s.starts_at) * 1000)::float8 AS starts_ms, (extract(epoch FROM s.ends_at) * 1000)::float8 AS ends_ms,
               a.title, p.display_name AS name, p.phone, (extract(epoch FROM b.created_at) * 1000)::float8 AS created_ms
        FROM bookings b JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
        JOIN user_profiles p ON p.user_id = b.explorer_id
        WHERE a.club_id = ${clubId}::uuid AND s.starts_at >= ${start} AND s.starts_at < ${end}
        ORDER BY s.starts_at, b.created_at, b.id`);
      const header = ['booking_id', 'status', 'session_starts_at', 'activity', 'explorer', 'requested_at', ...(withPhone ? ['phone'] : [])];
      const data = rows.map((r) => [
        r.id,
        r.status,
        iso(r.starts_ms),
        r.title,
        r.name,
        iso(r.created_ms),
        ...(withPhone ? [this.bookingViews.phoneVisible(r.status, new Date(r.ends_ms)) ? r.phone : null] : []),
      ]);
      await this.audit.record(tx, {
        actor: user,
        action: 'export.bookings',
        targetType: 'club',
        targetId: clubId,
        clubId,
        metadata: { from: query.from, to: query.to, rowCount: data.length, phoneColumn: withPhone },
        requestId,
      });
      return toCsv(header, data);
    });
  }

  /** Approved bookings of the club's sessions (not cancelled) that start in the range, with attendance. */
  async participants(user: Principal, clubId: string, query: AnalyticsQuery, requestId?: string): Promise<string> {
    const { staff } = await requireInsights(this.db, this.clubAccess, user, clubId, 'exports.download');
    const withPhone = hasPermission(staff, 'bookings.manage');
    const { start, end } = bounds(query);
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ starts_ms: number; ends_ms: number; title: string; name: string; phone: string | null; attendance: string | null }>(sql`
        SELECT (extract(epoch FROM s.starts_at) * 1000)::float8 AS starts_ms, (extract(epoch FROM s.ends_at) * 1000)::float8 AS ends_ms,
               a.title, p.display_name AS name, p.phone, ar.status AS attendance
        FROM bookings b JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
        JOIN user_profiles p ON p.user_id = b.explorer_id
        LEFT JOIN attendance_records ar ON ar.booking_id = b.id
        WHERE a.club_id = ${clubId}::uuid AND b.status = 'approved' AND s.status <> 'cancelled' AND s.starts_at >= ${start} AND s.starts_at < ${end}
        ORDER BY s.starts_at, p.display_name, b.id`);
      const header = ['session_starts_at', 'activity', 'explorer', 'attendance', ...(withPhone ? ['phone'] : [])];
      const data = rows.map((r) => [
        iso(r.starts_ms),
        r.title,
        r.name,
        r.attendance,
        ...(withPhone ? [this.bookingViews.phoneVisible('approved', new Date(r.ends_ms)) ? r.phone : null] : []),
      ]);
      await this.audit.record(tx, {
        actor: user,
        action: 'export.participants',
        targetType: 'club',
        targetId: clubId,
        clubId,
        metadata: { from: query.from, to: query.to, rowCount: data.length, phoneColumn: withPhone },
        requestId,
      });
      return toCsv(header, data);
    });
  }

  /**
   * Followers with public profile fields only (Q-13), exactly as `social.listClubFollowers` shows
   * them to this staff member: people in a block with them are left out (M7). Whole list (v1).
   */
  async followers(user: Principal, clubId: string, requestId?: string): Promise<string> {
    await requireInsights(this.db, this.clubAccess, user, clubId, 'exports.download');
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ name: string; username: string | null; followed_ms: number }>(sql`
        SELECT p.display_name AS name, p.username, (extract(epoch FROM f.created_at) * 1000)::float8 AS followed_ms
        FROM club_follows f JOIN user_profiles p ON p.user_id = f.user_id
        WHERE f.club_id = ${clubId}::uuid AND ${visiblePerson(sql`f.user_id`, user.id)}
        ORDER BY f.created_at DESC, f.user_id DESC`);
      const data = rows.map((r) => [r.name, r.username, iso(r.followed_ms)]);
      await this.audit.record(tx, {
        actor: user,
        action: 'export.followers',
        targetType: 'club',
        targetId: clubId,
        clubId,
        metadata: { rowCount: data.length },
        requestId,
      });
      return toCsv(['display_name', 'username', 'followed_at'], data);
    });
  }
}
