import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { BookingView, MyWaitlistQuery, SessionWaitlistQuery, WaitlistEntryPage, WaitlistEntryView } from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database, type Transaction } from '../../database/database.module.js';
import { isUniqueViolation } from '../../database/errors.js';
import { activities, activitySessions, bookings, waitlistEntries } from '../../database/schema/index.js';
import { transactionWithRetry } from '../../database/transactions.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess, hasPermission } from '../clubs/club-access.service.js';
import { BookingViews } from './booking-views.js';
import { SeatLedger } from './seat-ledger.js';
import { NotificationsService } from '../notifications/notifications.service.js';

type EntryRow = typeof waitlistEntries.$inferSelect;
type EntryRole = 'owner' | 'manager' | 'staff' | 'none';

const invalidEntry = (detail: string) => ProblemException.conflict('WAITLIST_INVALID_STATE', 'Waitlist entry cannot change', detail);
const notBookable = () =>
  ProblemException.businessRule('SESSION_NOT_BOOKABLE', 'Session not bookable', 'It has started, was cancelled, or its club cannot take bookings.');

/** Waitlists (BR-WL-1..7). Every change locks the session row first (DATABASE_DESIGN §8). */
@Injectable()
export class WaitlistsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly ledger: SeatLedger,
    private readonly views: BookingViews,
    private readonly clubAccess: ClubAccess,
    private readonly cursors: Cursors,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * BR-WL-1: only for a full, bookable session, without an active booking or entry. The session
   * stays locked while fullness is checked, so a seat released meanwhile cannot slip past the
   * new entry back into the pool.
   */
  async join(user: Principal, sessionId: string): Promise<WaitlistEntryView> {
    const id = await transactionWithRetry(this.db, async (tx) => {
      const session = await this.ledger.lockSession(tx, sessionId);
      if (!session || !session.visible) throw ProblemException.notFound('No such session.');
      if (!session.bookable || session.status !== 'scheduled' || session.startsAt.getTime() <= Date.now()) throw notBookable();
      const [active] = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(eq(bookings.sessionId, sessionId), eq(bookings.explorerId, user.id), inArray(bookings.status, ['pending', 'approved'])));
      if (active) throw ProblemException.conflict('BOOKING_EXISTS', 'Already booked', 'You already have a booking for this session.');
      if (session.reservedCount < session.capacity) {
        throw ProblemException.conflict('SESSION_NOT_FULL', 'Seats are available', 'Book the session directly.');
      }
      try {
        const [row] = await tx.insert(waitlistEntries).values({ sessionId, userId: user.id }).returning({ id: waitlistEntries.id });
        return row!.id;
      } catch (error) {
        if (isUniqueViolation(error, 'waitlist_one_active_uq')) {
          throw ProblemException.conflict('WAITLIST_ENTRY_EXISTS', 'Already on the waitlist', 'You are already waiting for this session.');
        }
        throw error;
      }
    });
    return (await this.views.entries([id], false))[0]!;
  }

  /** The user leaves (`left`), or staff with `bookings.manage` remove the entry (`removed`); an offered seat is released. */
  async remove(user: Principal, entryId: string): Promise<void> {
    const { entry, role } = await this.require(user, entryId, ['owner', 'manager']);
    await transactionWithRetry(this.db, async (tx) => {
      const session = (await this.ledger.lockSession(tx, entry.sessionId))!;
      const current = await this.lockEntry(tx, entryId);
      if (current.status !== 'waiting' && current.status !== 'offered') throw invalidEntry('Only waiting or offered entries can be removed.');
      await tx
        .update(waitlistEntries)
        .set({ status: role === 'owner' ? 'left' : 'removed', updatedAt: sql`now()` })
        .where(eq(waitlistEntries.id, entryId));
      if (current.status === 'offered') await this.ledger.releaseSeat(tx, session);
    });
  }

  /** BR-WL-4: staff offer a free seat to a waiting entry, in any order. A manual offer is not a pre-approval (Q-03). */
  async offer(user: Principal, entryId: string): Promise<WaitlistEntryView> {
    const { entry } = await this.require(user, entryId, ['manager']);
    await transactionWithRetry(this.db, async (tx) => {
      const session = (await this.ledger.lockSession(tx, entry.sessionId))!;
      const current = await this.lockEntry(tx, entryId);
      if (current.status !== 'waiting') throw invalidEntry('Only waiting entries can be offered a seat.');
      const deadline = this.ledger.offerDeadline(session);
      if (!deadline) throw notBookable();
      if (session.reservedCount >= session.capacity) throw ProblemException.conflict('NO_FREE_SEAT', 'No free seat', 'Raise the capacity or wait for a seat to be released.');
      await this.ledger.adjust(tx, session, +1);
      await tx
        .update(waitlistEntries)
        .set({ status: 'offered', offeredAt: sql`now()`, offerExpiresAt: deadline, offeredBy: user.id, updatedAt: sql`now()` })
        .where(eq(waitlistEntries.id, entryId));
      await this.ledger.notifyOffered(tx, session, entryId, current.userId, user.id);
    });
    return (await this.views.entries([entryId], true))[0]!;
  }

  /**
   * BR-WL-6: accepting turns the held seat into a `pending` booking. An offer found expired, or
   * for a session that can no longer be booked, is closed and its seat released in the same
   * committed transaction, and the caller then gets the error.
   */
  async accept(user: Principal, entryId: string): Promise<BookingView> {
    const { entry } = await this.require(user, entryId, ['owner']);
    const outcome = await transactionWithRetry(this.db, async (tx): Promise<{ bookingId: string } | 'expired' | 'unbookable'> => {
      const session = (await this.ledger.lockSession(tx, entry.sessionId))!;
      const current = await this.lockEntry(tx, entryId);
      if (current.status !== 'offered') throw invalidEntry('Only an open offer can be accepted.');
      if (current.offerExpiresAt!.getTime() <= Date.now()) {
        await this.close(tx, entryId, 'expired');
        await this.ledger.releaseSeat(tx, session);
        return 'expired';
      }
      if (!session.bookable || session.status !== 'scheduled' || session.startsAt.getTime() <= Date.now()) {
        await this.close(tx, entryId, 'expired');
        await this.ledger.adjust(tx, session, -1); // back to the pool: nobody can be offered an unbookable seat
        return 'unbookable';
      }
      let booking: { id: string } | undefined;
      try {
        [booking] = await tx.insert(bookings).values({ sessionId: session.id, explorerId: user.id }).returning({ id: bookings.id });
      } catch (error) {
        if (isUniqueViolation(error, 'bookings_one_active_uq')) {
          throw ProblemException.conflict('BOOKING_EXISTS', 'Already booked', 'You already have a booking for this session.');
        }
        throw error;
      }
      await tx
        .update(waitlistEntries)
        .set({ status: 'accepted', bookingId: booking!.id, updatedAt: sql`now()` })
        .where(eq(waitlistEntries.id, entryId));
      await this.ledger.recordEvents(tx, [
        { bookingId: booking!.id, fromStatus: null, toStatus: 'pending', actor: 'explorer', actorUserId: user.id, reason: 'Accepted a waitlist offer' },
      ]);
      await this.notifications.toClubStaff(
        tx,
        session.clubId,
        'bookings.manage',
        { type: 'booking.requested', title: 'New booking request', body: session.activityTitle, data: { ...this.ledger.refs(session), bookingId: booking!.id } },
        user.id,
      );
      return { bookingId: booking!.id };
    });
    if (outcome === 'expired') throw ProblemException.conflict('OFFER_EXPIRED', 'Offer expired', 'The seat has passed to the next person.');
    if (outcome === 'unbookable') throw notBookable();
    return (await this.views.bookings([outcome.bookingId], false))[0]!;
  }

  /** BR-WL-5: the seat passes to the next entry, or back to the pool. */
  async decline(user: Principal, entryId: string): Promise<WaitlistEntryView> {
    const { entry } = await this.require(user, entryId, ['owner']);
    await transactionWithRetry(this.db, async (tx) => {
      const session = (await this.ledger.lockSession(tx, entry.sessionId))!;
      const current = await this.lockEntry(tx, entryId);
      if (current.status !== 'offered') throw invalidEntry('Only an open offer can be declined.');
      await this.close(tx, entryId, 'declined');
      await this.ledger.releaseSeat(tx, session);
    });
    return (await this.views.entries([entryId], false))[0]!;
  }

  /** The user's entries, newest first; `position` while waiting. */
  async listMine(user: Principal, query: MyWaitlistQuery): Promise<WaitlistEntryPage> {
    const scope = { user: user.id, sessionId: query.sessionId ?? null, active: query.active ?? null };
    const conditions: SQL[] = [eq(waitlistEntries.userId, user.id)];
    if (query.sessionId) conditions.push(eq(waitlistEntries.sessionId, query.sessionId));
    if (query.active) conditions.push(inArray(waitlistEntries.status, ['waiting', 'offered']));
    return this.page(conditions, 'desc', query, scope, false);
  }

  /** Staff with `bookings.manage`: the queue (waiting and offered, first in first) or one status. */
  async listForSession(user: Principal, sessionId: string, query: SessionWaitlistQuery): Promise<WaitlistEntryPage> {
    const [session] = await this.db
      .select({ clubId: activities.clubId })
      .from(activitySessions)
      .innerJoin(activities, eq(activities.id, activitySessions.activityId))
      .where(eq(activitySessions.id, sessionId));
    if (!session) throw ProblemException.notFound('No such session.');
    await this.clubAccess.require(user, session.clubId, 'bookings.manage');
    const scope = { sessionId, status: query.status ?? null };
    const conditions: SQL[] = [
      eq(waitlistEntries.sessionId, sessionId),
      query.status ? eq(waitlistEntries.status, query.status) : inArray(waitlistEntries.status, ['waiting', 'offered']),
    ];
    return this.page(conditions, 'asc', query, scope, true);
  }

  // ------------------------------------------------------------- helpers

  private async require(user: Principal, entryId: string, allowed: EntryRole[]): Promise<{ entry: EntryRow; role: EntryRole }> {
    const [row] = await this.db
      .select({ entry: waitlistEntries, clubId: activities.clubId })
      .from(waitlistEntries)
      .innerJoin(activitySessions, eq(activitySessions.id, waitlistEntries.sessionId))
      .innerJoin(activities, eq(activities.id, activitySessions.activityId))
      .where(eq(waitlistEntries.id, entryId));
    if (!row) throw ProblemException.notFound('No such waitlist entry.');
    let role: EntryRole = 'none';
    if (row.entry.userId === user.id) role = 'owner';
    else {
      const staff = await this.clubAccess.membership(row.clubId, user.id);
      if (staff) role = hasPermission(staff, 'bookings.manage') ? 'manager' : 'staff';
    }
    if (allowed.includes(role)) return { entry: row.entry, role };
    if (role === 'none' || role === 'owner') throw ProblemException.notFound('No such waitlist entry.');
    throw ProblemException.forbidden(role === 'staff' ? 'This needs the "bookings.manage" permission.' : 'Only the person on the waitlist can do this.');
  }

  private async lockEntry(tx: Transaction, entryId: string): Promise<EntryRow> {
    const [row] = await tx.select().from(waitlistEntries).where(eq(waitlistEntries.id, entryId)).for('update');
    return row!;
  }

  private async close(tx: Transaction, entryId: string, status: 'expired' | 'declined'): Promise<void> {
    await tx.update(waitlistEntries).set({ status, updatedAt: sql`now()` }).where(eq(waitlistEntries.id, entryId));
  }

  private async page(
    conditions: SQL[],
    direction: 'asc' | 'desc',
    query: { limit: number; cursor?: string },
    scope: unknown,
    staff: boolean,
  ): Promise<WaitlistEntryPage> {
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      const op = direction === 'asc' ? sql`>` : sql`<`;
      conditions.push(sql`(${waitlistEntries.createdAt}, ${waitlistEntries.id}) ${op} (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const order = direction === 'asc' ? [asc(waitlistEntries.createdAt), asc(waitlistEntries.id)] : [desc(waitlistEntries.createdAt), desc(waitlistEntries.id)];
    const rows = await this.db
      .select({ id: waitlistEntries.id, at: sql<string>`${waitlistEntries.createdAt}::text` })
      .from(waitlistEntries)
      .where(and(...conditions))
      .orderBy(...order)
      .limit(query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: await this.views.entries(page.map((r) => r.id), staff),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }
}

