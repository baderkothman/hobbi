import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import type { BookingView, ParticipantView, WaitlistEntryView } from '@hobbi/validation';
import { AppConfig } from '../../common/config/app-config.module.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import {
  activities,
  activitySessions,
  attendanceRecords,
  bookings,
  clubLocations,
  clubs,
  userProfiles,
  waitlistEntries,
} from '../../database/schema/index.js';
import { toLocationView } from '../clubs/clubs.service.js';

/** Columns shared by every view of a booking or waitlist entry: its session, activity and club. */
const context = {
  sessionId: activitySessions.id,
  startsAt: activitySessions.startsAt,
  endsAt: activitySessions.endsAt,
  timezone: activitySessions.timezone,
  sessionStatus: activitySessions.status,
  locationId: sql<string | null>`coalesce(${activitySessions.locationId}, ${activities.locationId})`,
  activityId: activities.id,
  activityTitle: activities.title,
  clubId: clubs.id,
  clubSlug: clubs.slug,
  clubName: clubs.name,
  clubVerified: sql<boolean>`${clubs.verificationStatus} = 'verified'`,
};

interface ContextRow {
  sessionId: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  sessionStatus: 'scheduled' | 'cancelled' | 'completed';
  locationId: string | null;
  activityId: string;
  activityTitle: string;
  clubId: string;
  clubSlug: string;
  clubName: string;
  clubVerified: boolean;
}

/** Builds API views for bookings, waitlist entries and participants in a few batched queries. */
@Injectable()
export class BookingViews {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly config: AppConfig,
  ) {}

  /** BR-BKG-9: approved, seen by staff with `bookings.manage`, and within the window after the session. */
  phoneVisible(status: string, endsAt: Date, now = Date.now()): boolean {
    return status === 'approved' && now <= endsAt.getTime() + this.config.env.PHONE_DISCLOSURE_DAYS * 86_400_000;
  }

  /** Views in the order of `ids`. `staff` adds the explorer block (and the phone, per BR-BKG-9). */
  async bookings(ids: string[], staff: boolean): Promise<BookingView[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({
        ...context,
        id: bookings.id,
        status: bookings.status,
        note: bookings.note,
        cancelledBy: bookings.cancelledBy,
        reason: bookings.reason,
        decidedAt: bookings.decidedAt,
        cancelledAt: bookings.cancelledAt,
        createdAt: bookings.createdAt,
        explorerId: bookings.explorerId,
        displayName: userProfiles.displayName,
        phone: userProfiles.phone,
        attendance: attendanceRecords.status,
      })
      .from(bookings)
      .innerJoin(activitySessions, eq(activitySessions.id, bookings.sessionId))
      .innerJoin(activities, eq(activities.id, activitySessions.activityId))
      .innerJoin(clubs, eq(clubs.id, activities.clubId))
      .leftJoin(userProfiles, eq(userProfiles.userId, bookings.explorerId))
      .leftJoin(attendanceRecords, eq(attendanceRecords.bookingId, bookings.id))
      .where(inArray(bookings.id, ids));
    const locations = await this.locations(rows);
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids
      .map((id) => byId.get(id))
      .filter((r): r is (typeof rows)[number] => Boolean(r))
      .map((r) => ({
        id: r.id,
        status: r.status,
        ...this.refs(r, locations),
        note: r.note,
        cancelledBy: r.cancelledBy,
        reason: r.reason,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        cancelledAt: r.cancelledAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        ticketAvailable: r.status === 'approved',
        explorer: staff
          ? {
              userId: r.explorerId,
              displayName: r.displayName ?? 'Deleted user',
              phone: this.phoneVisible(r.status, r.endsAt) ? (r.phone ?? null) : null,
            }
          : null,
        attendance: r.attendance ?? null,
      }));
  }

  /** Waitlist entries; `position` is computed for waiting entries (BR-WL-2). */
  async entries(ids: string[], staff: boolean): Promise<WaitlistEntryView[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({
        ...context,
        id: waitlistEntries.id,
        status: waitlistEntries.status,
        offeredAt: waitlistEntries.offeredAt,
        offerExpiresAt: waitlistEntries.offerExpiresAt,
        bookingId: waitlistEntries.bookingId,
        createdAt: waitlistEntries.createdAt,
        userId: waitlistEntries.userId,
        displayName: userProfiles.displayName,
        position: sql<number | null>`CASE WHEN ${waitlistEntries.status} = 'waiting' THEN (
          SELECT count(*)::int + 1 FROM waitlist_entries w
          WHERE w.session_id = ${waitlistEntries.sessionId} AND w.status = 'waiting'
            AND (w.created_at, w.id) < (${waitlistEntries.createdAt}, ${waitlistEntries.id})
        ) END`,
      })
      .from(waitlistEntries)
      .innerJoin(activitySessions, eq(activitySessions.id, waitlistEntries.sessionId))
      .innerJoin(activities, eq(activities.id, activitySessions.activityId))
      .innerJoin(clubs, eq(clubs.id, activities.clubId))
      .leftJoin(userProfiles, eq(userProfiles.userId, waitlistEntries.userId))
      .where(inArray(waitlistEntries.id, ids));
    const locations = await this.locations(rows);
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids
      .map((id) => byId.get(id))
      .filter((r): r is (typeof rows)[number] => Boolean(r))
      .map((r) => ({
        id: r.id,
        status: r.status,
        ...this.refs(r, locations),
        position: r.position,
        offeredAt: r.offeredAt?.toISOString() ?? null,
        offerExpiresAt: r.offerExpiresAt?.toISOString() ?? null,
        bookingId: r.bookingId,
        createdAt: r.createdAt.toISOString(),
        user: staff ? { userId: r.userId, displayName: r.displayName ?? 'Deleted user' } : null,
      }));
  }

  /** Participants (approved bookings) as staff see them. */
  async participants(ids: string[]): Promise<ParticipantView[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({
        id: bookings.id,
        status: bookings.status,
        note: bookings.note,
        explorerId: bookings.explorerId,
        endsAt: activitySessions.endsAt,
        displayName: userProfiles.displayName,
        phone: userProfiles.phone,
        attendanceStatus: attendanceRecords.status,
        method: attendanceRecords.method,
        recordedAt: attendanceRecords.recordedAt,
      })
      .from(bookings)
      .innerJoin(activitySessions, eq(activitySessions.id, bookings.sessionId))
      .leftJoin(userProfiles, eq(userProfiles.userId, bookings.explorerId))
      .leftJoin(attendanceRecords, eq(attendanceRecords.bookingId, bookings.id))
      .where(inArray(bookings.id, ids));
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids
      .map((id) => byId.get(id))
      .filter((r): r is (typeof rows)[number] => Boolean(r))
      .map((r) => ({
        bookingId: r.id,
        explorer: {
          userId: r.explorerId,
          displayName: r.displayName ?? 'Deleted user',
          phone: this.phoneVisible(r.status, r.endsAt) ? (r.phone ?? null) : null,
        },
        note: r.note,
        attendance:
          r.attendanceStatus && r.method && r.recordedAt
            ? { status: r.attendanceStatus, method: r.method, recordedAt: r.recordedAt.toISOString() }
            : null,
      }));
  }

  private async locations(rows: { locationId: string | null }[]) {
    const ids = [...new Set(rows.map((r) => r.locationId).filter((id): id is string => Boolean(id)))];
    const found = ids.length ? await this.db.select().from(clubLocations).where(inArray(clubLocations.id, ids)) : [];
    return new Map(found.map((l) => [l.id, toLocationView(l)]));
  }

  private refs(r: ContextRow, locations: Map<string, ReturnType<typeof toLocationView>>) {
    return {
      session: {
        id: r.sessionId,
        startsAt: r.startsAt.toISOString(),
        endsAt: r.endsAt.toISOString(),
        timezone: r.timezone,
        status: r.sessionStatus,
        location: (r.locationId && locations.get(r.locationId)) || null,
      },
      activity: { id: r.activityId, title: r.activityTitle },
      club: { id: r.clubId, slug: r.clubSlug, name: r.clubName, verified: r.clubVerified },
    };
  }
}
