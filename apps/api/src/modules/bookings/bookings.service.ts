import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type {
  BookingPage,
  BookingView,
  ClubBookingsQuery,
  CreateBookingRequest,
  MyBookingsQuery,
  ParticipationList,
  TicketView,
} from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database, type Transaction } from '../../database/database.module.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { isUniqueViolation } from '../../database/errors.js';
import { activities, activitySessions, attendanceRecords, bookings, clubLocations, userProfiles, waitlistEntries } from '../../database/schema/index.js';
import { transactionWithRetry } from '../../database/transactions.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess, hasPermission } from '../clubs/club-access.service.js';
import { BookingViews } from './booking-views.js';
import { newTicketCode } from './ticket-code.js';
import { buildCalendar } from './ics.js';
import { SeatLedger } from './seat-ledger.js';

type BookingRow = typeof bookings.$inferSelect;

/** How the caller relates to a booking: its explorer, club staff with or without `bookings.manage`, or nobody. */
export type BookingRole = 'owner' | 'manager' | 'staff' | 'none';

export interface BookingAccess {
  booking: BookingRow;
  clubId: string;
  role: BookingRole;
}

const invalidState = (detail: string) => ProblemException.conflict('BOOKING_INVALID_STATE', 'Booking cannot change', detail);

@Injectable()
export class BookingsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly ledger: SeatLedger,
    private readonly views: BookingViews,
    private readonly clubAccess: ClubAccess,
    private readonly cursors: Cursors,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------------------------------------------------------------- access

  async access(user: Principal, bookingId: string): Promise<BookingAccess> {
    const [row] = await this.db
      .select({ booking: bookings, clubId: activities.clubId })
      .from(bookings)
      .innerJoin(activitySessions, eq(activitySessions.id, bookings.sessionId))
      .innerJoin(activities, eq(activities.id, activitySessions.activityId))
      .where(eq(bookings.id, bookingId))
      .limit(1);
    if (!row) throw ProblemException.notFound('No such booking.');
    if (row.booking.explorerId === user.id) return { ...row, role: 'owner' };
    const staff = await this.clubAccess.membership(row.clubId, user.id);
    return { ...row, role: staff ? (hasPermission(staff, 'bookings.manage') ? 'manager' : 'staff') : 'none' };
  }

  /** The explorer, or the club's staff with `bookings.manage`; other staff 403, everyone else 404. */
  async require(user: Principal, bookingId: string, allowed: BookingRole[]): Promise<BookingAccess> {
    const found = await this.access(user, bookingId);
    if (allowed.includes(found.role)) return found;
    if (found.role === 'none') throw ProblemException.notFound('No such booking.');
    throw ProblemException.forbidden(found.role === 'staff' ? 'This needs the "bookings.manage" permission.' : 'Only the explorer who booked can do this.');
  }

  // ---------------------------------------------------------------- create

  /**
   * BR-BKG-1..4, DATABASE_DESIGN §8: one transaction claims a seat with a conditional UPDATE, then
   * inserts the pending booking; the partial unique index turns a duplicate into a rollback (seat
   * included). A `waiting` entry of the explorer for this session is closed as `left`; an open
   * offer must be accepted instead (it already holds a seat).
   */
  async create(user: Principal, sessionId: string, input: CreateBookingRequest): Promise<BookingView> {
    const id = await transactionWithRetry(this.db, async (tx) => {
      const [offer] = await tx
        .select({ id: waitlistEntries.id })
        .from(waitlistEntries)
        .where(and(eq(waitlistEntries.sessionId, sessionId), eq(waitlistEntries.userId, user.id), eq(waitlistEntries.status, 'offered')));
      if (offer) {
        throw ProblemException.conflict('WAITLIST_OFFER_PENDING', 'You have a seat on offer', `Accept waitlist offer ${offer.id} instead.`);
      }
      if (!(await this.ledger.claimSeat(tx, sessionId))) return null;
      // Checked again under the session lock the claim now holds: every offer path takes that lock
      // first, so an offer made between the check above and the claim is seen here, and no explorer
      // ends up holding a booking and an offer at once.
      const [raced] = await tx
        .select({ id: waitlistEntries.id })
        .from(waitlistEntries)
        .where(and(eq(waitlistEntries.sessionId, sessionId), eq(waitlistEntries.userId, user.id), eq(waitlistEntries.status, 'offered')));
      if (raced) {
        throw ProblemException.conflict('WAITLIST_OFFER_PENDING', 'You have a seat on offer', `Accept waitlist offer ${raced.id} instead.`);
      }
      let created: { id: string } | undefined;
      try {
        [created] = await tx.insert(bookings).values({ sessionId, explorerId: user.id, note: input.note ?? null }).returning({ id: bookings.id });
      } catch (error) {
        if (isUniqueViolation(error, 'bookings_one_active_uq')) throw this.bookingExists();
        throw error;
      }
      await tx
        .update(waitlistEntries)
        .set({ status: 'left', updatedAt: sql`now()` })
        .where(and(eq(waitlistEntries.sessionId, sessionId), eq(waitlistEntries.userId, user.id), eq(waitlistEntries.status, 'waiting')));
      await this.ledger.recordEvents(tx, [{ bookingId: created!.id, fromStatus: null, toStatus: 'pending', actor: 'explorer', actorUserId: user.id }]);
      const session = (await this.ledger.readSession(tx, sessionId))!; // locked by the claim
      await this.notifications.toClubStaff(
        tx,
        session.clubId,
        'bookings.manage',
        { type: 'booking.requested', title: 'New booking request', body: session.activityTitle, data: { ...this.ledger.refs(session), bookingId: created!.id } },
        user.id,
      );
      return created!.id;
    });
    if (!id) throw await this.whyNotBookable(user, sessionId);
    return (await this.views.bookings([id], false))[0]!;
  }

  /** One follow-up read after a failed claim names the reason, most specific first. */
  private async whyNotBookable(user: Principal, sessionId: string): Promise<ProblemException> {
    const session = await this.ledger.readSession(this.db, sessionId);
    if (!session || !session.visible) return ProblemException.notFound('No such session.');
    const [active] = await this.db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.sessionId, sessionId), eq(bookings.explorerId, user.id), inArray(bookings.status, ['pending', 'approved'])));
    if (active) return this.bookingExists();
    if (!session.bookable || session.status !== 'scheduled' || session.startsAt.getTime() <= Date.now()) {
      return ProblemException.businessRule('SESSION_NOT_BOOKABLE', 'Session not bookable', 'It has started, was cancelled, or its club cannot take bookings.');
    }
    return ProblemException.conflict('SESSION_FULL', 'Session full', 'Join the waitlist to be offered the next free seat.');
  }

  /** A decision on the explorer's booking, told to the explorer (never to the staff member who made it). */
  private async notifyExplorer(
    tx: Transaction,
    booking: BookingRow,
    type: 'booking.approved' | 'booking.rejected' | 'booking.cancelled',
    title: string,
    actorUserId: string,
  ): Promise<void> {
    const session = (await this.ledger.readSession(tx, booking.sessionId))!;
    await this.notifications.toUsers(
      tx,
      [booking.explorerId],
      { type, title, body: session.activityTitle, data: { ...this.ledger.refs(session), bookingId: booking.id } },
      actorUserId,
    );
  }

  private bookingExists() {
    return ProblemException.conflict('BOOKING_EXISTS', 'Already booked', 'You already have a pending or approved booking for this session.');
  }

  // ------------------------------------------------------------ decisions

  /** BR-BKG-6: pending only, before the session starts; issues the ticket. No seat changes hands. */
  async approve(user: Principal, bookingId: string): Promise<BookingView> {
    const { booking } = await this.require(user, bookingId, ['manager']);
    await this.db.transaction(async (tx) => {
      // Codes are unique per session (FD-17): skip any already issued for it. The unique index backs this up.
      const issued = new Set(
        (await tx.select({ code: bookings.ticketCode }).from(bookings).where(eq(bookings.sessionId, booking.sessionId))).map((r) => r.code),
      );
      let ticketCode = newTicketCode();
      while (issued.has(ticketCode)) ticketCode = newTicketCode();
      const [row] = await tx
        .update(bookings)
        .set({ status: 'approved', ticketCode, decidedBy: user.id, decidedAt: sql`now()`, updatedAt: sql`now()` })
        .where(
          and(
            eq(bookings.id, bookingId),
            eq(bookings.status, 'pending'),
            sql`EXISTS (SELECT 1 FROM activity_sessions s WHERE s.id = ${bookings.sessionId} AND s.status = 'scheduled' AND s.starts_at > now())`,
          ),
        )
        .returning({ id: bookings.id });
      if (!row) throw invalidState('Only pending bookings of sessions that have not started can be approved.');
      await this.ledger.recordEvents(tx, [{ bookingId, fromStatus: 'pending', toStatus: 'approved', actor: 'club', actorUserId: user.id }]);
      await this.notifyExplorer(tx, booking, 'booking.approved', 'Booking approved', user.id);
    });
    return (await this.views.bookings([bookingId], true))[0]!;
  }

  /** Pending only; the seat goes to the waitlist or back to the pool. */
  async reject(user: Principal, bookingId: string, reason: string | undefined): Promise<BookingView> {
    const { booking } = await this.require(user, bookingId, ['manager']);
    await transactionWithRetry(this.db, async (tx) => {
      const session = (await this.ledger.lockSession(tx, booking.sessionId))!;
      const [row] = await tx
        .update(bookings)
        .set({ status: 'rejected', reason: reason ?? null, decidedBy: user.id, decidedAt: sql`now()`, updatedAt: sql`now()` })
        .where(and(eq(bookings.id, bookingId), eq(bookings.status, 'pending')))
        .returning({ id: bookings.id });
      if (!row) throw invalidState('Only pending bookings can be rejected.');
      await this.ledger.recordEvents(tx, [{ bookingId, fromStatus: 'pending', toStatus: 'rejected', actor: 'club', actorUserId: user.id, reason }]);
      await this.notifyExplorer(tx, booking, 'booking.rejected', 'Booking not accepted', user.id);
      await this.ledger.releaseSeat(tx, session);
    });
    return (await this.views.bookings([bookingId], true))[0]!;
  }

  /**
   * BR-BKG-7: the explorer cancels a pending or approved booking until the session starts (Q-04);
   * staff with `bookings.manage` until it ends, with a reason. The seat is released.
   */
  async cancel(user: Principal, bookingId: string, reason: string | undefined): Promise<BookingView> {
    const { booking, role } = await this.require(user, bookingId, ['owner', 'manager']);
    const byClub = role === 'manager';
    if (byClub && !reason) {
      throw new ProblemException({
        status: 400,
        code: 'VALIDATION_FAILED',
        title: 'Validation failed',
        errors: [{ path: 'body.reason', message: 'Required when the club cancels' }],
      });
    }
    await transactionWithRetry(this.db, async (tx) => {
      const session = (await this.ledger.lockSession(tx, booking.sessionId))!;
      const deadline = byClub ? session.endsAt : session.startsAt;
      if (deadline.getTime() <= Date.now()) {
        throw invalidState(byClub ? 'The session has ended.' : 'The session has started; contact the club.');
      }
      const [before] = await tx.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, bookingId)).for('update');
      if (before!.status !== 'pending' && before!.status !== 'approved') throw invalidState('Only pending or approved bookings can be cancelled.');
      await tx
        .update(bookings)
        .set({ status: 'cancelled', cancelledBy: byClub ? 'club' : 'explorer', reason: reason ?? null, cancelledAt: sql`now()`, updatedAt: sql`now()` })
        .where(eq(bookings.id, bookingId));
      await this.ledger.recordEvents(tx, [
        { bookingId, fromStatus: before!.status, toStatus: 'cancelled', actor: byClub ? 'club' : 'explorer', actorUserId: user.id, reason },
      ]);
      if (byClub) {
        await this.notifyExplorer(tx, booking, 'booking.cancelled', 'Booking cancelled by the club', user.id);
      } else {
        await this.notifications.toClubStaff(
          tx,
          session.clubId,
          'bookings.manage',
          { type: 'booking.cancelled', title: 'Booking cancelled', body: session.activityTitle, data: { ...this.ledger.refs(session), bookingId } },
          user.id,
        );
      }
      await this.ledger.releaseSeat(tx, session);
    });
    return (await this.views.bookings([bookingId], byClub))[0]!;
  }

  // ----------------------------------------------------------------- reads

  async get(user: Principal, bookingId: string): Promise<BookingView> {
    const { role } = await this.require(user, bookingId, ['owner', 'manager']);
    return (await this.views.bookings([bookingId], role === 'manager'))[0]!;
  }

  /** BR-BKG-10: the explorer's own approved booking only. */
  async ticket(user: Principal, bookingId: string): Promise<TicketView> {
    const { booking } = await this.require(user, bookingId, ['owner']);
    if (booking.status !== 'approved' || !booking.ticketCode) throw invalidState('Tickets exist only for approved bookings.');
    const [view] = await this.views.bookings([bookingId], false);
    const [profile] = await this.db.select({ displayName: userProfiles.displayName }).from(userProfiles).where(eq(userProfiles.userId, user.id));
    return {
      bookingId,
      ticketCode: booking.ticketCode,
      session: view!.session,
      activity: view!.activity,
      club: view!.club,
      holderName: profile?.displayName ?? '',
    };
  }

  /** BR-BKG-10: an iCalendar file for the explorer's own approved booking, without contact details. */
  async calendar(user: Principal, bookingId: string): Promise<string> {
    const { booking } = await this.require(user, bookingId, ['owner']);
    if (booking.status !== 'approved') throw invalidState('Calendar files exist only for approved bookings.');
    const [view] = await this.views.bookings([bookingId], false);
    const location = view!.session.location;
    const [venue] = location ? await this.db.select().from(clubLocations).where(eq(clubLocations.id, location.id)) : [];
    return buildCalendar({
      uid: `booking-${bookingId}@hobbi`,
      title: view!.activity.title,
      description: `Booked with ${view!.club.name} on Hobbi.`,
      location: venue
        ? [venue.name, venue.addressLine1, venue.addressLine2, venue.postalCode, venue.city, venue.countryCode].filter(Boolean).join(', ')
        : null,
      startsAt: new Date(view!.session.startsAt),
      endsAt: new Date(view!.session.endsAt),
      stamp: new Date(),
      cancelled: view!.session.status === 'cancelled',
    });
  }

  /**
   * Where the explorer stands on each session: their latest booking (with attendance) and latest
   * waitlist entry. One query per table for the whole batch; untouched sessions are left out. The
   * server decides state, so every surface shows the same thing (UI-UX plan P0.1).
   */
  async participation(user: Principal, sessionIds: string[]): Promise<ParticipationList> {
    const ids = [...new Set(sessionIds)];
    const [bookingRows, entryRows] = await Promise.all([
      this.db
        .selectDistinctOn([bookings.sessionId], {
          sessionId: bookings.sessionId,
          id: bookings.id,
          status: bookings.status,
          attendance: attendanceRecords.status,
        })
        .from(bookings)
        .leftJoin(attendanceRecords, eq(attendanceRecords.bookingId, bookings.id))
        .where(and(eq(bookings.explorerId, user.id), inArray(bookings.sessionId, ids)))
        .orderBy(bookings.sessionId, desc(bookings.createdAt), desc(bookings.id)),
      this.db
        .selectDistinctOn([waitlistEntries.sessionId], {
          sessionId: waitlistEntries.sessionId,
          id: waitlistEntries.id,
          status: waitlistEntries.status,
          offerExpiresAt: waitlistEntries.offerExpiresAt,
          position: sql<number | null>`CASE WHEN ${waitlistEntries.status} = 'waiting' THEN (
            SELECT count(*)::int + 1 FROM waitlist_entries w
            WHERE w.session_id = ${waitlistEntries.sessionId} AND w.status = 'waiting'
              AND (w.created_at, w.id) < (${waitlistEntries.createdAt}, ${waitlistEntries.id})
          ) END`,
        })
        .from(waitlistEntries)
        .where(and(eq(waitlistEntries.userId, user.id), inArray(waitlistEntries.sessionId, ids)))
        .orderBy(waitlistEntries.sessionId, desc(waitlistEntries.createdAt), desc(waitlistEntries.id)),
    ]);
    const booking = new Map(bookingRows.map((r) => [r.sessionId, r]));
    const entry = new Map(entryRows.map((r) => [r.sessionId, r]));
    const data = ids
      .filter((id) => booking.has(id) || entry.has(id))
      .map((sessionId) => {
        const b = booking.get(sessionId);
        const w = entry.get(sessionId);
        return {
          sessionId,
          booking: b ? { id: b.id, status: b.status, attendance: b.attendance ?? null } : null,
          waitlist: w ? { id: w.id, status: w.status, position: w.position, offerExpiresAt: w.offerExpiresAt?.toISOString() ?? null } : null,
        };
      });
    return { data };
  }

  /** The explorer's bookings: newest first, or `upcoming` (soonest first) / `past` (latest first). */
  async listMine(user: Principal, query: MyBookingsQuery): Promise<BookingPage> {
    const scope = { user: user.id, status: query.status ?? null, when: query.when ?? null };
    const conditions: SQL[] = [eq(bookings.explorerId, user.id)];
    if (query.status) conditions.push(eq(bookings.status, query.status));
    let sortCol: SQL;
    let direction: 'asc' | 'desc';
    if (query.when === 'upcoming') {
      conditions.push(sql`${activitySessions.startsAt} >= now()`);
      sortCol = sql`${activitySessions.startsAt}`;
      direction = 'asc';
    } else if (query.when === 'past') {
      conditions.push(sql`${activitySessions.startsAt} < now()`);
      sortCol = sql`${activitySessions.startsAt}`;
      direction = 'desc';
    } else {
      sortCol = sql`${bookings.createdAt}`;
      direction = 'desc';
    }
    return this.page(conditions, sortCol, direction, query, scope, false);
  }

  /** BR-ATT-1 / RBAC: the club's queue, oldest first, for staff with `bookings.manage`. */
  async listForClub(user: Principal, clubId: string, query: ClubBookingsQuery): Promise<BookingPage> {
    await this.clubAccess.require(user, clubId, 'bookings.manage');
    const scope = { clubId, status: query.status ?? null, sessionId: query.sessionId ?? null, activityId: query.activityId ?? null };
    const conditions: SQL[] = [eq(activities.clubId, clubId)];
    if (query.status) conditions.push(eq(bookings.status, query.status));
    if (query.sessionId) conditions.push(eq(bookings.sessionId, query.sessionId));
    if (query.activityId) conditions.push(eq(activities.id, query.activityId));
    return this.page(conditions, sql`${bookings.createdAt}`, 'asc', query, scope, true);
  }

  private async page(
    conditions: SQL[],
    sortCol: SQL,
    direction: 'asc' | 'desc',
    query: { limit: number; cursor?: string },
    scope: unknown,
    staff: boolean,
  ): Promise<BookingPage> {
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(
        direction === 'asc'
          ? sql`(${sortCol}, ${bookings.id}) > (${after.at}::timestamptz, ${after.id}::uuid)`
          : sql`(${sortCol}, ${bookings.id}) < (${after.at}::timestamptz, ${after.id}::uuid)`,
      );
    }
    const order = direction === 'asc' ? [asc(sortCol), asc(bookings.id)] : [desc(sortCol), desc(bookings.id)];
    const rows = await this.db
      .select({ id: bookings.id, at: sql<string>`${sortCol}::text` })
      .from(bookings)
      .innerJoin(activitySessions, eq(activitySessions.id, bookings.sessionId))
      .innerJoin(activities, eq(activities.id, activitySessions.activityId))
      .where(and(...conditions))
      .orderBy(...order)
      .limit(query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: await this.views.bookings(page.map((r) => r.id), staff),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }
}

