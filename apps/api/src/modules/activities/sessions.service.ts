import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gte, inArray, lt, sql, type SQL } from 'drizzle-orm';
import type {
  ActivitySessionPage,
  ActivitySessionsQuery,
  ActivitySessionView,
  ClubSessionPage,
  ClubSessionsQuery,
  CreateSessionRequest,
  UpdateSessionRequest,
} from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { activities, activitySessions, clubLocations } from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess, hasPermission } from '../clubs/club-access.service.js';
import { toLocationView } from '../clubs/clubs.service.js';
import { ActivitiesService, type ActivityRow } from './activities.service.js';
import { isValidTimeZone } from './zoned-time.js';
import { transactionWithRetry } from '../../database/transactions.js';
import { SeatLedger } from '../bookings/seat-ledger.js';
import { NotificationsService } from '../notifications/notifications.service.js';

export type SessionRow = typeof activitySessions.$inferSelect;

export function assertTimeZone(timeZone: string, path: string): void {
  if (!isValidTimeZone(timeZone)) {
    throw new ProblemException({
      status: 422,
      code: 'INVALID_TIMEZONE',
      title: 'Unknown time zone',
      errors: [{ path, message: 'Not an IANA time zone this server knows' }],
    });
  }
}

/** A capacity for new sessions: the given one, else the activity default (BR-ACT-6). */
export function resolveCapacity(given: number | null | undefined, activity: ActivityRow, path: string): number {
  const capacity = given ?? activity.defaultCapacity;
  if (capacity === null || capacity === undefined) {
    throw new ProblemException({
      status: 422,
      code: 'ACTIVITY_INCOMPLETE',
      title: 'Capacity needed',
      detail: 'Give a capacity, or set the activity’s default capacity first.',
      errors: [{ path, message: 'Required while the activity has no default capacity' }],
    });
  }
  return capacity;
}

const invalidSession = (detail: string) => ProblemException.conflict('SESSION_INVALID_STATE', 'Session cannot change', detail);

@Injectable()
export class SessionsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly activities: ActivitiesService,
    private readonly ledger: SeatLedger,
    private readonly notifications: NotificationsService,
    private readonly cursors: Cursors,
    private readonly clubAccess: ClubAccess,
  ) {}

  /** BR-ACT-5/6: a single future occurrence in the venue's time zone. */
  async create(user: Principal, activityId: string, input: CreateSessionRequest): Promise<ActivitySessionView> {
    const { activity } = await this.activities.loadForManage(user, activityId);
    if (activity.status === 'archived') throw ProblemException.conflict('ACTIVITY_INVALID_STATE', 'Archived activities cannot be scheduled');
    assertTimeZone(input.timezone, 'body.timezone');
    if (Date.parse(input.startsAt) <= Date.now()) throw ProblemException.businessRule('SESSION_IN_PAST', 'Session in the past', 'Sessions must start in the future.');
    const capacity = resolveCapacity(input.capacity, activity, 'body.capacity');
    if (input.locationId) await this.activities.assertLocation(activity.clubId, input.locationId);
    const [row] = await this.db
      .insert(activitySessions)
      .values({
        activityId,
        startsAt: new Date(input.startsAt),
        endsAt: new Date(input.endsAt),
        timezone: input.timezone,
        capacity,
        locationId: input.locationId ?? null,
      })
      .returning();
    return (await this.views([row!], activity))[0]!;
  }

  /**
   * Only future scheduled sessions change, and capacity never drops below seats already reserved:
   * one guarded UPDATE decides, so a concurrent booking cannot slip between check and write.
   * A series session edited here is marked overridden; later series edits leave it alone.
   */
  async update(user: Principal, sessionId: string, patch: UpdateSessionRequest): Promise<ActivitySessionView> {
    const { session, activity } = await this.loadForManage(user, sessionId);
    if (patch.timezone !== undefined) assertTimeZone(patch.timezone, 'body.timezone');
    if (patch.startsAt !== undefined && Date.parse(patch.startsAt) <= Date.now()) {
      throw ProblemException.businessRule('SESSION_IN_PAST', 'Session in the past', 'Sessions must start in the future.');
    }
    if (patch.locationId) await this.activities.assertLocation(activity.clubId, patch.locationId);
    const startsAt = patch.startsAt !== undefined ? sql`${patch.startsAt}::timestamptz` : sql`${activitySessions.startsAt}`;
    const endsAt = patch.endsAt !== undefined ? sql`${patch.endsAt}::timestamptz` : sql`${activitySessions.endsAt}`;
    const conditions: SQL[] = [
      eq(activitySessions.id, sessionId),
      eq(activitySessions.status, 'scheduled'),
      sql`${activitySessions.startsAt} > now()`,
      sql`${endsAt} > ${startsAt}`,
    ];
    if (patch.capacity !== undefined) conditions.push(sql`${activitySessions.reservedCount} <= ${patch.capacity}`);
    // Session row first (DATABASE_DESIGN §8): a raised capacity offers its new seats to the waitlist
    // before anyone else can book them (BR-WL-3).
    const row = await transactionWithRetry(this.db, async (tx) => {
      await this.ledger.lockSession(tx, sessionId);
      const [updated] = await tx
      .update(activitySessions)
      .set({
        ...(patch.startsAt !== undefined ? { startsAt: new Date(patch.startsAt) } : {}),
        ...(patch.endsAt !== undefined ? { endsAt: new Date(patch.endsAt) } : {}),
        ...(patch.timezone !== undefined ? { timezone: patch.timezone } : {}),
        ...(patch.capacity !== undefined ? { capacity: patch.capacity } : {}),
        ...(patch.locationId !== undefined ? { locationId: patch.locationId } : {}),
        seriesOverridden: sql`${activitySessions.seriesId} IS NOT NULL`,
        updatedAt: sql`now()`,
      })
      .where(and(...conditions))
      .returning();
      if (updated && patch.capacity !== undefined) {
        const locked = (await this.ledger.lockSession(tx, sessionId))!;
        await this.ledger.offerFreeSeats(tx, locked);
      }
      // BR-ACT-7: a new start time or place is news for everyone holding a seat.
      const moved = patch.startsAt !== undefined && Date.parse(patch.startsAt) !== session.startsAt.getTime();
      const relocated = patch.locationId !== undefined && patch.locationId !== session.locationId;
      if (updated && (moved || relocated)) {
        const current = (await this.ledger.readSession(tx, sessionId))!;
        await this.notifications.toSessionBookers(
          tx,
          sessionId,
          ['pending', 'approved'],
          { type: 'session.changed', title: 'Session changed', body: `${current.activityTitle}: new ${moved ? 'time' : 'place'}`, data: this.ledger.refs(current) },
          user.id,
        );
      }
      return updated;
    });
    if (row) return (await this.views([(await this.find(sessionId))!], activity))[0]!;

    const current = (await this.find(sessionId)) ?? session;
    if (current.status !== 'scheduled' || current.startsAt.getTime() <= Date.now()) {
      throw invalidSession('Only future scheduled sessions can change.');
    }
    if (patch.capacity !== undefined && current.reservedCount > patch.capacity) {
      throw ProblemException.conflict(
        'CAPACITY_BELOW_RESERVED',
        'Capacity below reserved seats',
        `${current.reservedCount} seat(s) are already reserved.`,
      );
    }
    throw new ProblemException({
      status: 400,
      code: 'VALIDATION_FAILED',
      title: 'Validation failed',
      errors: [{ path: 'body.endsAt', message: 'Must be after startsAt' }],
    });
  }

  /** BR-ACT-7/8: cancelling keeps the row with its reason, and cancels its bookings and waitlist. */
  async cancel(user: Principal, sessionId: string, reason: string): Promise<ActivitySessionView> {
    const { activity } = await this.loadForManage(user, sessionId);
    // BR-ACT-8: bookings are cancelled by the club, the waitlist expires, no seat stays held.
    await transactionWithRetry(this.db, async (tx) => {
      const locked = (await this.ledger.lockSession(tx, sessionId))!;
      if (locked.status !== 'scheduled' || locked.startsAt.getTime() <= Date.now()) {
        throw invalidSession('Only future scheduled sessions can be cancelled.');
      }
      await tx
        .update(activitySessions)
        .set({ status: 'cancelled', cancelledReason: reason, updatedAt: sql`now()` })
        .where(eq(activitySessions.id, sessionId));
      await this.ledger.cancelSessionCascade(tx, locked, reason, user.id);
    });
    return (await this.views([(await this.find(sessionId))!], activity))[0]!;
  }

  /**
   * The schedule, soonest first. The public sees scheduled sessions from now on; staff with
   * `activities.manage` may filter by status and look back with `from`.
   */
  async listForActivity(viewer: Principal | null, activityId: string, query: ActivitySessionsQuery): Promise<ActivitySessionPage> {
    const { activity, staff } = await this.activities.loadVisible(viewer, activityId);
    const manager = hasPermission(staff, 'activities.manage');
    const now = new Date();
    const from = query.from ? new Date(query.from) : now;
    const status = manager ? (query.status ?? null) : 'scheduled';
    const scope = { activityId, from: query.from ?? null, to: query.to ?? null, status, manager };
    const conditions: SQL[] = [eq(activitySessions.activityId, activityId), gte(activitySessions.startsAt, manager || from > now ? from : now)];
    if (query.to) conditions.push(lt(activitySessions.startsAt, new Date(query.to)));
    if (status) conditions.push(eq(activitySessions.status, status));
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(${activitySessions.startsAt}, ${activitySessions.id}) > (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const rows = await this.db
      .select({ session: activitySessions, at: sql<string>`${activitySessions.startsAt}::text` })
      .from(activitySessions)
      .where(and(...conditions))
      .orderBy(asc(activitySessions.startsAt), asc(activitySessions.id))
      .limit(query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: await this.views(page.map((r) => r.session), activity),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.session.id }, scope) : null },
    };
  }

  /**
   * Every session of the club's activities in a date range, soonest first, with live booking,
   * attendance and waitlist counts (UI-UX plan P3.1). For staff who run the day: `bookings.manage`
   * or `activities.manage`.
   */
  async listForClub(user: Principal, clubId: string, query: ClubSessionsQuery): Promise<ClubSessionPage> {
    const { staff } = await this.clubAccess.require(user, clubId, 'any');
    if (!hasPermission(staff, 'bookings.manage') && !hasPermission(staff, 'activities.manage')) {
      throw ProblemException.forbidden('This needs the "bookings.manage" or "activities.manage" permission.');
    }
    const scope = { clubId, from: query.from, to: query.to, status: query.status ?? null };
    const conditions: SQL[] = [
      eq(activities.clubId, clubId),
      gte(activitySessions.startsAt, new Date(query.from)),
      lt(activitySessions.startsAt, new Date(query.to)),
    ];
    if (query.status) conditions.push(eq(activitySessions.status, query.status));
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(${activitySessions.startsAt}, ${activitySessions.id}) > (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const count = (where: SQL) => sql<number>`(SELECT count(*)::int FROM bookings b WHERE b.session_id = ${activitySessions.id} AND ${where})`;
    const rows = await this.db
      .select({
        session: activitySessions,
        activity: { id: activities.id, title: activities.title, status: activities.status, locationId: activities.locationId },
        at: sql<string>`${activitySessions.startsAt}::text`,
        pending: count(sql`b.status = 'pending'`),
        approved: count(sql`b.status = 'approved'`),
        checkedIn: count(sql`b.status = 'approved' AND EXISTS (SELECT 1 FROM attendance_records a WHERE a.booking_id = b.id AND a.status = 'present')`),
        waitlist: sql<number>`(SELECT count(*)::int FROM waitlist_entries w WHERE w.session_id = ${activitySessions.id} AND w.status IN ('waiting', 'offered'))`,
      })
      .from(activitySessions)
      .innerJoin(activities, eq(activities.id, activitySessions.activityId))
      .where(and(...conditions))
      .orderBy(asc(activitySessions.startsAt), asc(activitySessions.id))
      .limit(query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const locationIds = [...new Set(page.map((r) => r.session.locationId ?? r.activity.locationId).filter((id): id is string => Boolean(id)))];
    const locations = locationIds.length ? await this.db.select().from(clubLocations).where(inArray(clubLocations.id, locationIds)) : [];
    return {
      data: page.map((r) => {
        const location = locations.find((l) => l.id === (r.session.locationId ?? r.activity.locationId));
        return {
          id: r.session.id,
          activityId: r.session.activityId,
          seriesId: r.session.seriesId,
          startsAt: r.session.startsAt.toISOString(),
          endsAt: r.session.endsAt.toISOString(),
          timezone: r.session.timezone,
          location: location ? toLocationView(location) : null,
          capacity: r.session.capacity,
          availableSeats: Math.max(0, r.session.capacity - r.session.reservedCount),
          status: r.session.status,
          cancelledReason: r.session.cancelledReason,
          activity: { id: r.activity.id, title: r.activity.title, status: r.activity.status },
          counts: { pending: r.pending, approved: r.approved, checkedIn: r.checkedIn, waitlist: r.waitlist },
        };
      }),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.session.id }, scope) : null },
    };
  }

  async find(sessionId: string): Promise<SessionRow | null> {
    const [row] = await this.db.select().from(activitySessions).where(eq(activitySessions.id, sessionId)).limit(1);
    return row ?? null;
  }

  /** 404 unless the caller can see the session's activity; 403 without `activities.manage`. */
  private async loadForManage(user: Principal, sessionId: string): Promise<{ session: SessionRow; activity: ActivityRow }> {
    const session = await this.find(sessionId);
    if (!session) throw ProblemException.notFound('No such session.');
    const { activity } = await this.activities.loadForManage(user, session.activityId);
    return { session, activity };
  }

  async views(rows: SessionRow[], activity: ActivityRow): Promise<ActivitySessionView[]> {
    const locationIds = [...new Set(rows.map((r) => r.locationId ?? activity.locationId).filter((id): id is string => Boolean(id)))];
    const locations = locationIds.length ? await this.db.select().from(clubLocations).where(inArray(clubLocations.id, locationIds)) : [];
    return rows.map((row) => {
      const location = locations.find((l) => l.id === (row.locationId ?? activity.locationId));
      return {
        id: row.id,
        activityId: row.activityId,
        seriesId: row.seriesId,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
        timezone: row.timezone,
        location: location ? toLocationView(location) : null,
        capacity: row.capacity,
        availableSeats: Math.max(0, row.capacity - row.reservedCount),
        status: row.status,
        cancelledReason: row.cancelledReason,
      };
    });
  }
}
