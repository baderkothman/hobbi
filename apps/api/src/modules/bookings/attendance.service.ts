import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import type { AttendanceView, CheckInResult, ParticipantPage, PageQuery } from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { activities, activitySessions, attendanceRecords, bookings } from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess } from '../clubs/club-access.service.js';
import { BookingViews } from './booking-views.js';
import { BookingsService } from './bookings.service.js';
import { normalizeTicketCode } from './ticket-code.js';

const HOUR = 3_600_000;
/** BR-ATT-2: from 1 hour before the start until 7 days after the end. */
const OPENS_BEFORE = HOUR;
const CLOSES_AFTER = 7 * 24 * HOUR;

/** Participants and attendance (BR-ATT-1, BR-ATT-2), for staff with `bookings.manage`. */
@Injectable()
export class AttendanceService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly bookingsService: BookingsService,
    private readonly views: BookingViews,
    private readonly clubAccess: ClubAccess,
    private readonly cursors: Cursors,
  ) {}

  /** Approved bookings of the session, in booking order. Phones follow BR-BKG-9. */
  async participants(user: Principal, sessionId: string, query: PageQuery): Promise<ParticipantPage> {
    await this.requireSession(user, sessionId);
    const scope = { sessionId };
    const conditions: SQL[] = [eq(bookings.sessionId, sessionId), eq(bookings.status, 'approved')];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(${bookings.createdAt}, ${bookings.id}) > (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const rows = await this.db
      .select({ id: bookings.id, at: sql<string>`${bookings.createdAt}::text` })
      .from(bookings)
      .where(and(...conditions))
      .orderBy(asc(bookings.createdAt), asc(bookings.id))
      .limit(query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: await this.views.participants(page.map((r) => r.id)),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  /** Manual attendance on an approved booking, within the window; recording again overwrites. */
  async record(user: Principal, bookingId: string, status: AttendanceView['status']): Promise<AttendanceView> {
    const { booking } = await this.bookingsService.require(user, bookingId, ['manager']);
    if (booking.status !== 'approved') throw ProblemException.conflict('BOOKING_INVALID_STATE', 'Not a participant', 'Attendance is recorded for approved bookings only.');
    await this.assertWindow(booking.sessionId);
    const [row] = await this.db
      .insert(attendanceRecords)
      .values({ bookingId, status, method: 'manual', recordedBy: user.id })
      .onConflictDoUpdate({
        target: attendanceRecords.bookingId,
        set: { status, method: 'manual', recordedBy: user.id, recordedAt: sql`now()` },
      })
      .returning();
    return { status: row!.status, method: row!.method, recordedAt: row!.recordedAt.toISOString() };
  }

  /**
   * Ticket check-in (BR-ATT-2): the code must belong to an approved booking of this session.
   * Checking in twice is harmless and says so; a manual `absent` or `excused` becomes `present`.
   */
  async checkIn(user: Principal, sessionId: string, ticketCode: string): Promise<CheckInResult> {
    await this.requireSession(user, sessionId);
    const [booking] = await this.db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.ticketCode, normalizeTicketCode(ticketCode)), eq(bookings.sessionId, sessionId), eq(bookings.status, 'approved')));
    if (!booking) {
      throw ProblemException.businessRule('TICKET_NOT_VALID', 'Ticket not valid', 'No approved booking of this session has this ticket.');
    }
    await this.assertWindow(sessionId);
    const [existing] = await this.db.select().from(attendanceRecords).where(eq(attendanceRecords.bookingId, booking.id));
    const alreadyCheckedIn = existing?.status === 'present';
    if (!alreadyCheckedIn) {
      await this.db
        .insert(attendanceRecords)
        .values({ bookingId: booking.id, status: 'present', method: 'ticket', recordedBy: user.id })
        .onConflictDoUpdate({
          target: attendanceRecords.bookingId,
          set: { status: 'present', method: 'ticket', recordedBy: user.id, recordedAt: sql`now()` },
          setWhere: sql`${attendanceRecords.status} <> 'present'`,
        });
    }
    const [participant] = await this.views.participants([booking.id]);
    return { bookingId: booking.id, explorer: participant!.explorer, attendance: participant!.attendance!, alreadyCheckedIn };
  }

  private async requireSession(user: Principal, sessionId: string): Promise<void> {
    const [session] = await this.db
      .select({ clubId: activities.clubId })
      .from(activitySessions)
      .innerJoin(activities, eq(activities.id, activitySessions.activityId))
      .where(eq(activitySessions.id, sessionId));
    if (!session) throw ProblemException.notFound('No such session.');
    await this.clubAccess.require(user, session.clubId, 'bookings.manage');
  }

  private async assertWindow(sessionId: string): Promise<void> {
    const [session] = await this.db
      .select({ startsAt: activitySessions.startsAt, endsAt: activitySessions.endsAt, status: activitySessions.status })
      .from(activitySessions)
      .where(eq(activitySessions.id, sessionId));
    const now = Date.now();
    const open = session!.startsAt.getTime() - OPENS_BEFORE <= now && now <= session!.endsAt.getTime() + CLOSES_AFTER;
    if (!open || session!.status === 'cancelled') {
      throw ProblemException.businessRule(
        'ATTENDANCE_WINDOW_CLOSED',
        'Attendance window closed',
        'Attendance is recorded from 1 hour before the session starts until 7 days after it ends.',
      );
    }
  }
}
