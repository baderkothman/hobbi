import { Global, Injectable, Module } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { AppConfig } from '../../common/config/app-config.module.js';
import type { DbExecutor, Transaction } from '../../database/database.module.js';
import { activitySessions, bookingEvents, bookings, waitlistEntries } from '../../database/schema/index.js';
import { NotificationsService } from '../notifications/notifications.service.js';

type BookingStatus = (typeof bookings.$inferSelect)['status'];
type Actor = 'explorer' | 'club' | 'system';

/** A locked session row with what decides whether its seats can be booked or offered. */
export interface LockedSession {
  id: string;
  activityId: string;
  activityTitle: string;
  clubId: string;
  status: 'scheduled' | 'cancelled' | 'completed';
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  reservedCount: number;
  /** Published activity of an active, verified, not deleted club. */
  bookable: boolean;
  /** Visible to the public: published activity of an active club (verification aside). */
  visible: boolean;
}

export interface EventInput {
  bookingId: string;
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  actor: Actor;
  actorUserId: string | null;
  reason?: string | null;
}

/**
 * The only code that changes seat counts (DATABASE_DESIGN §8). Invariant, per session:
 *
 *   reserved_count = pending bookings + approved bookings + offered waitlist entries ≤ capacity
 *
 * Every caller runs inside a transaction and takes the session row lock first (`lockSession`, or
 * the conditional `UPDATE` in `claimSeat`), then touches bookings, then waitlist entries. That one
 * lock order covers booking, release, offer, accept, join, capacity changes, session cancellation,
 * the sweeps and anonymization, so they cannot deadlock one another.
 */
@Injectable()
export class SeatLedger {
  constructor(
    private readonly config: AppConfig,
    private readonly notifications: NotificationsService,
  ) {}

  /** Locks the session row (`FOR UPDATE OF s`), or returns null when it does not exist. */
  lockSession(tx: Transaction, sessionId: string): Promise<LockedSession | null> {
    return this.loadSession(tx, sessionId, true);
  }

  /** The same facts without a lock, for diagnosing a failed claim. */
  readSession(db: DbExecutor, sessionId: string): Promise<LockedSession | null> {
    return this.loadSession(db, sessionId, false);
  }

  private async loadSession(db: DbExecutor, sessionId: string, lock: boolean): Promise<LockedSession | null> {
    const { rows } = await db.execute<{
      id: string;
      activity_id: string;
      title: string;
      club_id: string;
      status: LockedSession['status'];
      starts_at_ms: number;
      ends_at_ms: number;
      capacity: number;
      reserved_count: number;
      bookable: boolean;
      visible: boolean;
    }>(sql`
      SELECT s.id, s.activity_id, a.title, a.club_id, s.status, s.capacity, s.reserved_count,
             (extract(epoch FROM s.starts_at) * 1000)::float8 AS starts_at_ms,
             (extract(epoch FROM s.ends_at) * 1000)::float8 AS ends_at_ms,
             (a.status = 'published' AND c.status = 'active' AND c.deleted_at IS NULL AND c.verification_status = 'verified') AS bookable,
             (a.status = 'published' AND c.status = 'active' AND c.deleted_at IS NULL) AS visible
      FROM activity_sessions s
      JOIN activities a ON a.id = s.activity_id
      JOIN clubs c ON c.id = a.club_id
      WHERE s.id = ${sessionId}::uuid
      ${lock ? sql`FOR UPDATE OF s` : sql``}`);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      activityId: row.activity_id,
      activityTitle: row.title,
      clubId: row.club_id,
      status: row.status,
      startsAt: new Date(row.starts_at_ms),
      endsAt: new Date(row.ends_at_ms),
      capacity: row.capacity,
      reservedCount: row.reserved_count,
      bookable: row.bookable,
      visible: row.visible,
    };
  }

  /**
   * Claims one seat for a new booking in a single conditional `UPDATE` (§8, step 1): the session
   * is scheduled and in the future, its activity published, its club active, verified and not
   * deleted, and a seat is free. False when any of that fails; the caller then reads why.
   */
  async claimSeat(tx: Transaction, sessionId: string): Promise<boolean> {
    const { rows } = await tx.execute(sql`
      UPDATE activity_sessions s
         SET reserved_count = s.reserved_count + 1, updated_at = now()
        FROM activities a, clubs c
       WHERE s.id = ${sessionId}::uuid
         AND a.id = s.activity_id AND c.id = a.club_id
         AND s.status = 'scheduled' AND s.starts_at > now()
         AND a.status = 'published' AND c.status = 'active' AND c.deleted_at IS NULL AND c.verification_status = 'verified'
         AND s.reserved_count < s.capacity
      RETURNING s.id`);
    return rows.length > 0;
  }

  /** When an offer made now would expire, or null when it is too late to offer (Q-03, Q-28). */
  offerDeadline(session: LockedSession, now = new Date()): Date | null {
    if (session.status !== 'scheduled' || !session.bookable) return null;
    const ttl = this.config.env.WAITLIST_OFFER_TTL_HOURS * 3_600_000;
    const cutoff = session.startsAt.getTime() - this.config.env.WAITLIST_OFFER_CUTOFF_HOURS * 3_600_000;
    const deadline = Math.min(now.getTime() + ttl, cutoff);
    return deadline > now.getTime() ? new Date(deadline) : null;
  }

  /**
   * A held seat was freed (§8, steps 3–4, BR-WL-3): it becomes an offer to the next waiting entry,
   * so `reserved_count` stays, or, when nobody waits or it is too late to offer, returns to the pool.
   * The session must be locked by the caller. Returns the entry offered, if any.
   */
  async releaseSeat(tx: Transaction, session: LockedSession): Promise<string | null> {
    const deadline = this.offerDeadline(session);
    if (deadline) {
      const offered = await this.offerNext(tx, session, deadline);
      if (offered) return offered;
    }
    await this.adjust(tx, session, -1);
    return null;
  }

  /** Seats that became free without a release (capacity raised) go to waiting entries first (BR-WL-3). */
  async offerFreeSeats(tx: Transaction, session: LockedSession): Promise<number> {
    const deadline = this.offerDeadline(session);
    let offered = 0;
    while (deadline && session.reservedCount < session.capacity) {
      if (!(await this.offerNext(tx, session, deadline))) break;
      await this.adjust(tx, session, +1);
      offered++;
    }
    return offered;
  }

  /** Adds `delta` to the locked session's `reserved_count` and mirrors it on `session`. */
  async adjust(tx: Transaction, session: LockedSession, delta: number): Promise<void> {
    if (delta === 0) return;
    await tx
      .update(activitySessions)
      .set({ reservedCount: sql`${activitySessions.reservedCount} + ${delta}`, updatedAt: sql`now()` })
      .where(eq(activitySessions.id, session.id));
    session.reservedCount += delta;
  }

  /**
   * Session cancelled (BR-ACT-8, BR-WL-7): its pending and approved bookings are cancelled by the
   * club with the session's reason, waiting and offered entries expire, and no seat stays held.
   * The caller has locked the session and set its status.
   */
  async cancelSessionCascade(tx: Transaction, session: LockedSession, reason: string, actorUserId: string | null): Promise<number> {
    const active = await tx
      .select({ id: bookings.id, status: bookings.status, explorerId: bookings.explorerId })
      .from(bookings)
      .where(and(eq(bookings.sessionId, session.id), inArray(bookings.status, ['pending', 'approved'])))
      .for('update');
    const cancelled = active.length
      ? await tx
          .update(bookings)
          .set({ status: 'cancelled', cancelledBy: 'club', reason, cancelledAt: sql`now()`, updatedAt: sql`now()` })
          .where(inArray(bookings.id, active.map((b) => b.id)))
          .returning({ id: bookings.id })
      : [];
    await this.recordEvents(
      tx,
      active.map((b) => ({ bookingId: b.id, fromStatus: b.status, toStatus: 'cancelled' as const, actor: 'club' as const, actorUserId, reason })),
    );
    const waiting = await tx
      .update(waitlistEntries)
      .set({ status: 'expired', updatedAt: sql`now()` })
      .where(and(eq(waitlistEntries.sessionId, session.id), inArray(waitlistEntries.status, ['waiting', 'offered'])))
      .returning({ userId: waitlistEntries.userId });
    await this.adjust(tx, session, -session.reservedCount);
    // One `session.cancelled` per person affected, not a `booking.cancelled` per booking (BR-ACT-8).
    await this.notifications.toUsers(
      tx,
      [...active.map((b) => b.explorerId), ...waiting.map((w) => w.userId)],
      { type: 'session.cancelled', title: 'Session cancelled', body: session.activityTitle, data: this.refs(session) },
      actorUserId,
    );
    return cancelled.length;
  }

  /**
   * Anonymization (DATABASE_DESIGN §7): the deleted explorer's bookings for sessions that have not
   * started are cancelled by the system, and their open waitlist entries closed as `left`, each
   * releasing its seat. Sessions are locked one at a time in id order. Past bookings stay as history.
   */
  async withdrawUser(tx: Transaction, userId: string): Promise<void> {
    const { rows } = await tx.execute<{ session_id: string }>(sql`
      SELECT b.session_id FROM bookings b JOIN activity_sessions s ON s.id = b.session_id
       WHERE b.explorer_id = ${userId}::uuid AND b.status IN ('pending', 'approved') AND s.starts_at > now()
      UNION
      SELECT w.session_id FROM waitlist_entries w WHERE w.user_id = ${userId}::uuid AND w.status IN ('waiting', 'offered')
      ORDER BY 1`);
    for (const { session_id: sessionId } of rows) {
      const session = (await this.lockSession(tx, sessionId))!;
      const held = await tx
        .select({ id: bookings.id, status: bookings.status })
        .from(bookings)
        .where(and(eq(bookings.sessionId, sessionId), eq(bookings.explorerId, userId), inArray(bookings.status, ['pending', 'approved'])))
        .for('update');
      const reason = 'The account was deleted.';
      if (held.length && session.startsAt.getTime() > Date.now()) {
        await tx
          .update(bookings)
          .set({ status: 'cancelled', cancelledBy: 'system', reason, cancelledAt: sql`now()`, updatedAt: sql`now()` })
          .where(inArray(bookings.id, held.map((b) => b.id)));
        await this.recordEvents(tx, held.map((b) => ({ bookingId: b.id, fromStatus: b.status, toStatus: 'cancelled' as const, actor: 'system' as const, actorUserId: null, reason })));
        for (const b of held) {
          await this.notifications.toClubStaff(
            tx,
            session.clubId,
            'bookings.manage',
            { type: 'booking.cancelled', title: 'Booking cancelled', body: session.activityTitle, data: { ...this.refs(session), bookingId: b.id } },
            null,
          );
        }
        for (const _ of held) await this.releaseSeat(tx, session);
      }
      const entries = await tx
        .select({ id: waitlistEntries.id, status: waitlistEntries.status })
        .from(waitlistEntries)
        .where(and(eq(waitlistEntries.sessionId, sessionId), eq(waitlistEntries.userId, userId), inArray(waitlistEntries.status, ['waiting', 'offered'])))
        .for('update');
      if (entries.length) {
        await tx
          .update(waitlistEntries)
          .set({ status: 'left', updatedAt: sql`now()` })
          .where(inArray(waitlistEntries.id, entries.map((e) => e.id)));
      }
      for (const entry of entries) if (entry.status === 'offered') await this.releaseSeat(tx, session);
    }
  }

  async recordEvents(tx: Transaction, events: EventInput[]): Promise<void> {
    if (events.length === 0) return;
    await tx.insert(bookingEvents).values(events.map((e) => ({ ...e, reason: e.reason ?? null })));
  }

  /** `waitlist.offered` to the person now holding an offer: every offer path ends here (BR-WL-3/4). */
  async notifyOffered(tx: Transaction, session: LockedSession, entryId: string, userId: string, actorUserId: string | null): Promise<void> {
    await this.notifications.toUsers(
      tx,
      [userId],
      { type: 'waitlist.offered', title: 'A seat is free for you', body: session.activityTitle, data: { ...this.refs(session), entryId } },
      actorUserId,
    );
  }

  refs(session: LockedSession): Record<string, string> {
    return { sessionId: session.id, activityId: session.activityId, clubId: session.clubId };
  }

  /** Locks and offers to the first `waiting` entry in queue order; the caller accounts for the seat. */
  private async offerNext(tx: Transaction, session: LockedSession, deadline: Date): Promise<string | null> {
    const [next] = await tx
      .select({ id: waitlistEntries.id, userId: waitlistEntries.userId })
      .from(waitlistEntries)
      .where(and(eq(waitlistEntries.sessionId, session.id), eq(waitlistEntries.status, 'waiting')))
      .orderBy(asc(waitlistEntries.createdAt), asc(waitlistEntries.id))
      .limit(1)
      .for('update');
    if (!next) return null;
    await tx
      .update(waitlistEntries)
      .set({ status: 'offered', offeredAt: sql`now()`, offerExpiresAt: deadline, offeredBy: null, updatedAt: sql`now()` })
      .where(eq(waitlistEntries.id, next.id));
    await this.notifyOffered(tx, session, next.id, next.userId, null);
    return next.id;
  }
}

@Global()
@Module({ providers: [SeatLedger], exports: [SeatLedger] })
export class SeatLedgerModule {}
