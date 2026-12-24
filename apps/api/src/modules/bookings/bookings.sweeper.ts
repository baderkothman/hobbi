import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import { DRIZZLE, type Database, type Transaction } from '../../database/database.module.js';
import { activitySessions, bookings, waitlistEntries } from '../../database/schema/index.js';
import { DrizzleIdempotencyStore } from '../../infrastructure/idempotency/drizzle-idempotency.store.js';
import { SeatLedger } from './seat-ledger.js';

const BATCH = 50;

export interface SweepResult {
  expiredBookings: number;
  expiredEntries: number;
  expiredOffers: number;
  completedSessions: number;
  purgedKeys: number;
}

/**
 * Tidies time-bound states every 5 minutes (`JOBS_ENABLED`). Correctness never waits for it:
 * every transition checks the clock itself. This job only brings statuses and seat counts up to
 * date:
 * - sessions that started: pending bookings and open waitlist entries expire (BR-BKG-8, BR-WL-7);
 * - offers past their deadline expire, and their seat passes on (BR-WL-5);
 * - sessions that ended become `completed`;
 * - long-expired idempotency records are purged.
 *
 * It claims **sessions** with `FOR UPDATE SKIP LOCKED`, then touches their bookings and entries,
 * which keeps the lock order of DATABASE_DESIGN §8 and lets several instances share the work.
 */
@Injectable()
export class BookingsSweeper {
  private readonly logger = new Logger(BookingsSweeper.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly ledger: SeatLedger,
    private readonly idempotency: DrizzleIdempotencyStore,
  ) {}

  @Cron('*/5 * * * *', { name: 'bookings-sweep', waitForCompletion: true })
  async run(): Promise<SweepResult> {
    const result: SweepResult = { expiredBookings: 0, expiredEntries: 0, expiredOffers: 0, completedSessions: 0, purgedKeys: 0 };
    try {
      let lastId: string | null = null;
      for (;;) {
        const claimed: string[] = await this.db.transaction(async (tx) => {
          const { rows } = await tx.execute<{ id: string }>(sql`
            SELECT s.id FROM activity_sessions s
            WHERE ${lastId ? sql`s.id > ${lastId}::uuid AND` : sql``} (
              (s.starts_at <= now() AND (
                EXISTS (SELECT 1 FROM bookings b WHERE b.session_id = s.id AND b.status = 'pending')
                OR EXISTS (SELECT 1 FROM waitlist_entries w WHERE w.session_id = s.id AND w.status IN ('waiting', 'offered'))))
              OR EXISTS (SELECT 1 FROM waitlist_entries w WHERE w.session_id = s.id AND w.status = 'offered' AND w.offer_expires_at <= now()))
            ORDER BY s.id
            LIMIT ${BATCH}
            FOR UPDATE OF s SKIP LOCKED`);
          for (const { id } of rows) await this.tidy(tx, id, result);
          return rows.map((r) => r.id);
        });
        lastId = claimed.at(-1) ?? lastId;
        if (claimed.length < BATCH) break;
      }
      const completed = await this.db
        .update(activitySessions)
        .set({ status: 'completed', updatedAt: sql`now()` })
        .where(and(eq(activitySessions.status, 'scheduled'), lte(activitySessions.endsAt, sql`now()`)))
        .returning({ id: activitySessions.id });
      result.completedSessions = completed.length;
      result.purgedKeys = await this.idempotency.purgeExpired();
      if (Object.values(result).some((n) => n > 0)) this.logger.log({ msg: 'bookings sweep', ...result });
    } catch (error) {
      this.logger.error({ msg: 'bookings sweep failed' }, error instanceof Error ? error.stack : String(error));
    }
    return result;
  }

  private async tidy(tx: Transaction, sessionId: string, result: SweepResult): Promise<void> {
    const session = (await this.ledger.lockSession(tx, sessionId))!;
    if (session.startsAt.getTime() <= Date.now()) {
      const pending = await tx
        .update(bookings)
        .set({ status: 'expired', updatedAt: sql`now()` })
        .where(and(eq(bookings.sessionId, sessionId), eq(bookings.status, 'pending')))
        .returning({ id: bookings.id });
      await this.ledger.recordEvents(
        tx,
        pending.map((b) => ({ bookingId: b.id, fromStatus: 'pending' as const, toStatus: 'expired' as const, actor: 'system' as const, actorUserId: null })),
      );
      const entries = await tx
        .select({ id: waitlistEntries.id, status: waitlistEntries.status })
        .from(waitlistEntries)
        .where(and(eq(waitlistEntries.sessionId, sessionId), inArray(waitlistEntries.status, ['waiting', 'offered'])))
        .for('update');
      if (entries.length) {
        await tx
          .update(waitlistEntries)
          .set({ status: 'expired', updatedAt: sql`now()` })
          .where(inArray(waitlistEntries.id, entries.map((e) => e.id)));
      }
      // Offered entries held seats; after the start nothing is offered again, so they return to the pool.
      const offered = entries.filter((e) => e.status === 'offered').length;
      await this.ledger.adjust(tx, session, -(pending.length + offered));
      result.expiredBookings += pending.length;
      result.expiredEntries += entries.length;
      return;
    }
    const lapsed = await tx
      .update(waitlistEntries)
      .set({ status: 'expired', updatedAt: sql`now()` })
      .where(and(eq(waitlistEntries.sessionId, sessionId), eq(waitlistEntries.status, 'offered'), lte(waitlistEntries.offerExpiresAt, sql`now()`)))
      .returning({ id: waitlistEntries.id });
    for (const _ of lapsed) await this.ledger.releaseSeat(tx, session);
    result.expiredOffers += lapsed.length;
  }
}
