import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { CreateSeriesRequest, SeriesList, SeriesView, UpdateSeriesRequest } from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { activities, activitySeries, activitySessions, waitlistEntries } from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';
import { ActivitiesService, type ActivityRow } from './activities.service.js';
import { assertTimeZone, resolveCapacity } from './sessions.service.js';
import { expandRecurrence, localDate } from './zoned-time.js';

type SeriesRow = typeof activitySeries.$inferSelect;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** BR-ACT-9: sessions exist this far ahead; the daily job keeps the horizon rolling. */
export const HORIZON_DAYS = 90;
const DAY = 86_400_000;
const JOB_BATCH = 50;

const validation = (path: string, message: string) =>
  new ProblemException({ status: 400, code: 'VALIDATION_FAILED', title: 'Validation failed', errors: [{ path, message }] });

/**
 * Recurring series (BR-ACT-9). A series is a rule; its sessions are ordinary rows generated up
 * to the horizon, each remembering its `series_slot` (local date), so generation is idempotent (a unique
 * index on (series, slot) with ON CONFLICT DO NOTHING) and never re-creates a moved or cancelled one.
 */
@Injectable()
export class SeriesService {
  private readonly logger = new Logger(SeriesService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly activities: ActivitiesService,
  ) {}

  async create(user: Principal, activityId: string, input: CreateSeriesRequest): Promise<SeriesView> {
    const { activity } = await this.activities.loadForManage(user, activityId);
    if (activity.status === 'archived') throw ProblemException.conflict('ACTIVITY_INVALID_STATE', 'Archived activities cannot be scheduled');
    assertTimeZone(input.timezone, 'body.timezone');
    resolveCapacity(input.capacity, activity, 'body.capacity');
    if (input.locationId) await this.activities.assertLocation(activity.clubId, input.locationId);
    const series = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(activitySeries)
        .values({
          activityId,
          frequency: input.frequency,
          interval: input.interval,
          byWeekday: input.frequency === 'weekly' ? [...new Set(input.byWeekday)].sort((a, b) => a - b) : [],
          startsOn: input.startsOn,
          endsOn: input.endsOn ?? null,
          localStartTime: input.localStartTime,
          durationMinutes: input.durationMinutes,
          timezone: input.timezone,
          capacity: input.capacity ?? null,
          locationId: input.locationId ?? null,
        })
        .returning();
      return this.generate(tx, row!, activity, new Date());
    });
    return toView(series);
  }

  /** Staff only: the rules behind the schedule. */
  async list(user: Principal, activityId: string): Promise<SeriesList> {
    await this.activities.loadForManage(user, activityId);
    const rows = await this.db
      .select()
      .from(activitySeries)
      .where(eq(activitySeries.activityId, activityId))
      .orderBy(asc(activitySeries.createdAt), asc(activitySeries.id));
    return { data: rows.map(toView) };
  }

  /**
   * Changes apply to future sessions only: future generated sessions that are untouched and
   * unbooked are replaced by ones following the new rule. Sessions edited by hand, or with
   * reserved seats, keep their time and settings (the club can change or cancel them one by one).
   */
  async update(user: Principal, seriesId: string, patch: UpdateSeriesRequest): Promise<SeriesView> {
    const { series, activity } = await this.loadForManage(user, seriesId);
    if (patch.byWeekday !== undefined && series.frequency !== 'weekly') throw validation('body.byWeekday', 'Only for weekly series');
    if (patch.endsOn) {
      if (patch.endsOn < series.startsOn) throw validation('body.endsOn', 'Must not be before startsOn');
      if (Date.parse(patch.endsOn) - Date.parse(series.startsOn) > 366 * DAY) throw validation('body.endsOn', 'At most one year after startsOn');
    }
    if (patch.capacity !== undefined) resolveCapacity(patch.capacity, activity, 'body.capacity');
    if (patch.locationId) await this.activities.assertLocation(activity.clubId, patch.locationId);

    const updated = await this.db.transaction(async (tx) => {
      const [locked] = await tx.select().from(activitySeries).where(eq(activitySeries.id, seriesId)).for('update');
      if (locked?.status !== 'active') throw ProblemException.conflict('SERIES_INVALID_STATE', 'Series has ended');
      const [row] = await tx
        .update(activitySeries)
        .set({
          ...(patch.byWeekday !== undefined ? { byWeekday: [...new Set(patch.byWeekday)].sort((a, b) => a - b) } : {}),
          ...(patch.endsOn !== undefined ? { endsOn: patch.endsOn } : {}),
          ...(patch.localStartTime !== undefined ? { localStartTime: patch.localStartTime } : {}),
          ...(patch.durationMinutes !== undefined ? { durationMinutes: patch.durationMinutes } : {}),
          ...(patch.capacity !== undefined ? { capacity: patch.capacity } : {}),
          ...(patch.locationId !== undefined ? { locationId: patch.locationId } : {}),
          generatedUntil: null,
          updatedAt: sql`now()`,
        })
        .where(eq(activitySeries.id, seriesId))
        .returning();
      await tx.delete(activitySessions).where(this.replaceable(seriesId, 'replace'));
      return this.generate(tx, row!, activity, new Date());
    });
    return toView(updated);
  }

  /**
   * BR-ACT-9: stops generation and cancels future sessions without bookings (hand-edited ones
   * included); booked sessions stay until the club cancels them one by one.
   */
  async end(user: Principal, seriesId: string): Promise<SeriesView> {
    await this.loadForManage(user, seriesId);
    const ended = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(activitySeries)
        .set({ status: 'ended', updatedAt: sql`now()` })
        .where(and(eq(activitySeries.id, seriesId), eq(activitySeries.status, 'active')))
        .returning();
      if (!row) throw ProblemException.conflict('SERIES_INVALID_STATE', 'Series has already ended');
      const cancelled = await tx
        .update(activitySessions)
        .set({ status: 'cancelled', cancelledReason: 'The recurring series has ended.', updatedAt: sql`now()` })
        .where(this.replaceable(seriesId, 'end'))
        .returning({ id: activitySessions.id });
      // No seat is held on these sessions, but stale waiting entries close with them (BR-WL-7).
      if (cancelled.length) {
        await tx
          .update(waitlistEntries)
          .set({ status: 'expired', updatedAt: sql`now()` })
          .where(and(inArray(waitlistEntries.sessionId, cancelled.map((c) => c.id)), inArray(waitlistEntries.status, ['waiting', 'offered'])));
      }
      return row;
    });
    return toView(ended);
  }

  /**
   * Daily: extends every active series to the horizon. Rows are claimed with SKIP LOCKED, so
   * several instances share the work; generation is idempotent, so a crash mid-way is harmless.
   */
  @Cron(CronExpression.EVERY_DAY_AT_3AM, { name: 'series-horizon', waitForCompletion: true })
  async extendHorizons(now = new Date()): Promise<number> {
    let extended = 0;
    // Pages by id: each series is visited at most once per run, even one that stays due
    // (no capacity to generate with), so a run always ends.
    let lastId: string | null = null;
    try {
      for (;;) {
        const done = await this.db.transaction(async (tx) => {
          const due = await tx
            .select({ series: activitySeries, activity: activities })
            .from(activitySeries)
            .innerJoin(activities, eq(activities.id, activitySeries.activityId))
            .where(
              and(
                eq(activitySeries.status, 'active'),
                sql`${activities.status} <> 'archived'`,
                lastId ? sql`${activitySeries.id} > ${lastId}::uuid` : undefined,
                sql`(${activitySeries.generatedUntil} IS NULL OR ${activitySeries.generatedUntil} < ${isoDay(now.getTime() + (HORIZON_DAYS - 1) * DAY)}::date)`,
                sql`(${activitySeries.endsOn} IS NULL OR ${activitySeries.generatedUntil} IS NULL OR ${activitySeries.generatedUntil} < ${activitySeries.endsOn})`,
              ),
            )
            .orderBy(asc(activitySeries.id))
            .limit(JOB_BATCH)
            .for('update', { of: activitySeries, skipLocked: true });
          for (const { series, activity } of due) await this.generate(tx, series, activity, now);
          return due.map((d) => d.series.id);
        });
        extended += done.length;
        lastId = done.at(-1) ?? lastId;
        if (done.length < JOB_BATCH) break;
      }
      if (extended) this.logger.log({ msg: 'series horizon extended', series: extended });
    } catch (error) {
      this.logger.error({ msg: 'series horizon failed' }, error instanceof Error ? error.stack : String(error));
    }
    return extended;
  }

  /**
   * Inserts the occurrences from `now` to the horizon and records how far it got. Without a
   * capacity (series and activity default both cleared) nothing is generated until one is set.
   */
  private async generate(tx: Tx, series: SeriesRow, activity: ActivityRow, now: Date): Promise<SeriesRow> {
    const until = new Date(now.getTime() + HORIZON_DAYS * DAY);
    const capacity = series.capacity ?? activity.defaultCapacity;
    if (capacity !== null) {
      const occurrences = expandRecurrence(
        {
          frequency: series.frequency,
          interval: series.interval,
          byWeekday: series.byWeekday,
          startsOn: series.startsOn,
          endsOn: series.endsOn,
          localStartTime: series.localStartTime,
          durationMinutes: series.durationMinutes,
          timeZone: series.timezone,
        },
        now,
        until,
      );
      if (occurrences.length) {
        await tx
          .insert(activitySessions)
          .values(
            occurrences.map((o) => ({
              activityId: series.activityId,
              seriesId: series.id,
              seriesSlot: o.date,
              startsAt: o.startsAt,
              endsAt: o.endsAt,
              timezone: series.timezone,
              capacity,
              locationId: series.locationId,
            })),
          )
          .onConflictDoNothing();
      }
    }
    const [row] = await tx
      .update(activitySeries)
      .set({ generatedUntil: capacity === null ? null : localDate(until, series.timezone) })
      .where(eq(activitySeries.id, series.id))
      .returning();
    return row!;
  }

  /**
   * Future scheduled sessions of the series that hold no seat. For replacement (edits) they must
   * also be untouched by hand and have no booking or waitlist history at all, since those rows
   * keep their session (`restrict`). For ending, history does not matter: they are cancelled.
   */
  private replaceable(seriesId: string, mode: 'replace' | 'end') {
    return and(
      eq(activitySessions.seriesId, seriesId),
      eq(activitySessions.status, 'scheduled'),
      eq(activitySessions.reservedCount, 0),
      sql`${activitySessions.startsAt} > now()`,
      mode === 'replace' ? eq(activitySessions.seriesOverridden, false) : undefined,
      mode === 'replace' ? sql`NOT EXISTS (SELECT 1 FROM bookings b WHERE b.session_id = ${activitySessions.id})` : undefined,
      mode === 'replace' ? sql`NOT EXISTS (SELECT 1 FROM waitlist_entries w WHERE w.session_id = ${activitySessions.id})` : undefined,
    );
  }

  private async loadForManage(user: Principal, seriesId: string): Promise<{ series: SeriesRow; activity: ActivityRow }> {
    const [series] = await this.db.select().from(activitySeries).where(eq(activitySeries.id, seriesId)).limit(1);
    if (!series) throw ProblemException.notFound('No such series.');
    const { activity } = await this.activities.loadForManage(user, series.activityId);
    return { series, activity };
  }
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function toView(row: SeriesRow): SeriesView {
  return {
    id: row.id,
    activityId: row.activityId,
    frequency: row.frequency,
    interval: row.interval,
    byWeekday: row.byWeekday,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    localStartTime: row.localStartTime,
    durationMinutes: row.durationMinutes,
    timezone: row.timezone,
    capacity: row.capacity,
    locationId: row.locationId,
    status: row.status,
    generatedUntil: row.generatedUntil,
    createdAt: row.createdAt.toISOString(),
  };
}
