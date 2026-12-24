import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import type {
  ActivityPage,
  ActivityView,
  ClubActivitiesQuery,
  CreateActivityRequest,
  UpdateActivityRequest,
} from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import {
  activities,
  activitySessions,
  categories,
  clubLocations,
  clubs,
  clubSubscriptions,
} from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess, hasPermission, type ClubRow, type StaffMembership } from '../clubs/club-access.service.js';
import { toLocationView } from '../clubs/clubs.service.js';
import { MediaService } from '../media/media.service.js';

export type ActivityRow = typeof activities.$inferSelect;
type LocationRow = typeof clubLocations.$inferSelect;

export interface ActivityContext {
  activity: ActivityRow;
  club: ClubRow;
  staff: StaffMembership | null;
}

/** Public visibility: published, and the club is active (BR-ACT-1). Staff with `activities.manage` see every state. */
export function activityVisible(activity: ActivityRow, club: ClubRow, staff: StaffMembership | null): boolean {
  return (activity.status === 'published' && club.status === 'active') || hasPermission(staff, 'activities.manage');
}

const fail = (code: Parameters<typeof ProblemException.businessRule>[0], title: string, detail?: string) =>
  ProblemException.businessRule(code, title, detail);

@Injectable()
export class ActivitiesService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly clubAccess: ClubAccess,
    private readonly media: MediaService,
    private readonly cursors: Cursors,
  ) {}

  // ---------------------------------------------------------------- access

  /** The activity as `viewer` may see it; 404 when it does not exist or is not visible to them. */
  async loadVisible(viewer: Principal | null, activityId: string): Promise<ActivityContext> {
    const activity = await this.find(activityId);
    if (!activity) throw ProblemException.notFound('No such activity.');
    const club = await this.clubAccess.findClub(activity.clubId);
    if (!club) throw ProblemException.notFound('No such activity.');
    const staff = viewer ? await this.clubAccess.membership(club.id, viewer.id) : null;
    if (!activityVisible(activity, club, staff)) throw ProblemException.notFound('No such activity.');
    return { activity, club, staff };
  }

  /** For changes: 404 if not visible, 403 if visible but the caller lacks `activities.manage`. */
  async loadForManage(user: Principal, activityId: string): Promise<ActivityContext> {
    const context = await this.loadVisible(user, activityId);
    if (!hasPermission(context.staff, 'activities.manage')) {
      throw ProblemException.forbidden('This needs the "activities.manage" permission.');
    }
    return context;
  }

  // ---------------------------------------------------------------- CRUD

  /** BR-ACT-1: new activities are drafts; only title and category are required until publishing. */
  async create(user: Principal, clubId: string, input: CreateActivityRequest): Promise<ActivityView> {
    const { club, staff } = await this.clubAccess.require(user, clubId, 'activities.manage');
    await this.assertReferences(clubId, input);
    const [row] = await this.db
      .insert(activities)
      .values({
        clubId,
        categoryId: input.categoryId,
        title: input.title,
        description: input.description ?? null,
        locationId: input.locationId ?? null,
        priceMinor: input.price?.amountMinor ?? null,
        currency: input.price?.currency ?? null,
        defaultCapacity: input.defaultCapacity ?? null,
        coverMediaId: input.coverMediaId ?? null,
        createdBy: user.id,
      })
      .returning();
    return (await this.views([row!], user, new Map([[club.id, { club, staff }]])))[0]!;
  }

  async get(viewer: Principal | null, activityId: string): Promise<ActivityView> {
    const { activity, club, staff } = await this.loadVisible(viewer, activityId);
    return (await this.views([activity], viewer, new Map([[club.id, { club, staff }]])))[0]!;
  }

  /** Published activities keep their required fields (BR-ACT-2); archived ones are frozen. */
  async update(user: Principal, activityId: string, patch: UpdateActivityRequest): Promise<ActivityView> {
    const { activity, club, staff } = await this.loadForManage(user, activityId);
    if (activity.status === 'archived') throw ProblemException.conflict('ACTIVITY_INVALID_STATE', 'Archived activities cannot change');
    if (activity.status === 'published') {
      const cleared = (['locationId', 'price', 'defaultCapacity'] as const).filter((key) => key in patch && patch[key] === null);
      if (cleared.length) {
        throw new ProblemException({
          status: 422,
          code: 'ACTIVITY_INCOMPLETE',
          title: 'A published activity needs these fields',
          errors: cleared.map((key) => ({ path: `body.${key}`, message: 'Required while published' })),
        });
      }
    }
    await this.assertReferences(activity.clubId, patch);
    const set: Partial<typeof activities.$inferInsert> = {};
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.categoryId !== undefined) set.categoryId = patch.categoryId;
    if (patch.locationId !== undefined) set.locationId = patch.locationId;
    if (patch.price !== undefined) {
      set.priceMinor = patch.price?.amountMinor ?? null;
      set.currency = patch.price?.currency ?? null;
    }
    if (patch.defaultCapacity !== undefined) set.defaultCapacity = patch.defaultCapacity;
    if (patch.coverMediaId !== undefined) set.coverMediaId = patch.coverMediaId;
    // Guarded on the status the checks above saw: a concurrent publish or unpublish makes this a 409
    // instead of leaving a published activity without its required fields.
    const [row] = await this.db
      .update(activities)
      .set({ ...set, updatedAt: sql`now()` })
      .where(and(eq(activities.id, activityId), eq(activities.status, activity.status)))
      .returning();
    if (!row) throw ProblemException.conflict('ACTIVITY_INVALID_STATE', 'The activity changed meanwhile', 'Reload it and try again.');
    return (await this.views([row], user, new Map([[club.id, { club, staff }]])))[0]!;
  }

  /**
   * BR-ACT-4: only drafts are deleted (with their sessions and series). Drafts were never
   * published, so they never had bookings; M5 adds an explicit check when bookings exist.
   */
  async deleteDraft(user: Principal, activityId: string): Promise<void> {
    await this.loadForManage(user, activityId);
    const rows = await this.db
      .delete(activities)
      .where(and(eq(activities.id, activityId), eq(activities.status, 'draft')))
      .returning({ id: activities.id });
    if (!rows.length) {
      throw ProblemException.conflict('ACTIVITY_NOT_DRAFT', 'Only drafts can be deleted', 'Unpublish it instead.');
    }
  }

  /**
   * BR-ACT-2, as one guarded statement: the club is active and verified, its subscription active
   * (Q-07), the activity complete, not locked by an admin, with a future scheduled session.
   * When the statement changes nothing, one follow-up read names the first unmet condition.
   */
  async publish(user: Principal, activityId: string): Promise<ActivityView> {
    const { club, staff } = await this.loadForManage(user, activityId);
    const published = await this.db
      .update(activities)
      .set({ status: 'published', publishedAt: sql`coalesce(${activities.publishedAt}, now())`, updatedAt: sql`now()` })
      .where(
        and(
          eq(activities.id, activityId),
          inArray(activities.status, ['draft', 'unpublished']),
          eq(activities.unpublishedByAdmin, false),
          sql`${activities.locationId} IS NOT NULL AND ${activities.priceMinor} IS NOT NULL AND ${activities.defaultCapacity} IS NOT NULL`,
          sql`EXISTS (SELECT 1 FROM ${clubs} c WHERE c.id = ${activities.clubId} AND c.status = 'active' AND c.verification_status = 'verified')`,
          sql`EXISTS (SELECT 1 FROM ${clubSubscriptions} s WHERE s.club_id = ${activities.clubId} AND s.status = 'active')`,
          sql`EXISTS (SELECT 1 FROM ${categories} k WHERE k.id = ${activities.categoryId} AND k.active)`,
          sql`EXISTS (SELECT 1 FROM ${clubLocations} l WHERE l.id = ${activities.locationId} AND l.archived_at IS NULL)`,
          sql`EXISTS (SELECT 1 FROM ${activitySessions} x WHERE x.activity_id = ${activities.id} AND x.status = 'scheduled' AND x.starts_at > now())`,
        ),
      )
      .returning();
    if (!published.length) throw await this.whyNotPublishable(activityId);
    return (await this.views([published[0]!], user, new Map([[club.id, { club, staff }]])))[0]!;
  }

  /** BR-ACT-3: hidden from discovery and new bookings; existing bookings are kept. */
  async unpublish(user: Principal, activityId: string): Promise<ActivityView> {
    const { club, staff } = await this.loadForManage(user, activityId);
    const [row] = await this.db
      .update(activities)
      .set({ status: 'unpublished', updatedAt: sql`now()` })
      .where(and(eq(activities.id, activityId), eq(activities.status, 'published')))
      .returning();
    if (!row) throw ProblemException.conflict('ACTIVITY_INVALID_STATE', 'Only published activities can be unpublished');
    return (await this.views([row], user, new Map([[club.id, { club, staff }]])))[0]!;
  }

  /** Public: published activities. Staff with `activities.manage`: any status, filterable. Newest first. */
  async listForClub(viewer: Principal | null, clubId: string, query: ClubActivitiesQuery): Promise<ActivityPage> {
    const { club, staff } = await this.clubAccess.require(viewer, clubId, 'public');
    const manager = hasPermission(staff, 'activities.manage');
    const status = manager ? (query.status ?? null) : 'published';
    const scope = { clubId, status, manager };
    const conditions: SQL[] = [eq(activities.clubId, clubId)];
    if (status) conditions.push(eq(activities.status, status));
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(${activities.createdAt}, ${activities.id}) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const rows = await this.db
      .select({ activity: activities, at: sql<string>`${activities.createdAt}::text` })
      .from(activities)
      .where(and(...conditions))
      .orderBy(desc(activities.createdAt), desc(activities.id))
      .limit(query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: await this.views(page.map((r) => r.activity), viewer, new Map([[club.id, { club, staff }]])),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.activity.id }, scope) : null },
    };
  }

  // ------------------------------------------------------------- helpers

  async find(activityId: string): Promise<ActivityRow | null> {
    const [row] = await this.db.select().from(activities).where(eq(activities.id, activityId)).limit(1);
    return row ?? null;
  }

  /** Category active; location an active one of this club; cover this club's activity media. */
  private async assertReferences(
    clubId: string,
    input: { categoryId?: string; locationId?: string | null; coverMediaId?: string | null },
  ): Promise<void> {
    if (input.categoryId) {
      const [category] = await this.db
        .select({ id: categories.id })
        .from(categories)
        .where(and(eq(categories.id, input.categoryId), eq(categories.active, true)));
      if (!category) throw fail('UNKNOWN_CATEGORY', 'Unknown category');
    }
    if (input.locationId) await this.assertLocation(clubId, input.locationId);
    if (input.coverMediaId) await this.media.assertUsableClubImage(clubId, input.coverMediaId, 'activity_cover');
  }

  async assertLocation(clubId: string, locationId: string): Promise<void> {
    const [location] = await this.db
      .select({ id: clubLocations.id })
      .from(clubLocations)
      .where(and(eq(clubLocations.id, locationId), eq(clubLocations.clubId, clubId), isNull(clubLocations.archivedAt)));
    if (!location) throw fail('INVALID_LOCATION', 'Unknown location', "Use one of this club's active locations.");
  }

  private async whyNotPublishable(activityId: string): Promise<ProblemException> {
    const activity = (await this.find(activityId))!;
    if (activity.status === 'published') return ProblemException.conflict('ACTIVITY_INVALID_STATE', 'Already published');
    if (activity.status === 'archived') return ProblemException.conflict('ACTIVITY_INVALID_STATE', 'Archived activities cannot be published');
    if (activity.unpublishedByAdmin) {
      return fail('ACTIVITY_LOCKED_BY_ADMIN', 'Unpublished by Hobbi', 'Contact support to have it reviewed.');
    }
    const club = (await this.clubAccess.findClub(activity.clubId))!;
    if (club.status !== 'active' || club.verificationStatus !== 'verified') {
      return fail('CLUB_NOT_VERIFIED', 'Club not verified', 'Only verified clubs can publish bookable activities.');
    }
    const [subscription] = await this.db.select().from(clubSubscriptions).where(eq(clubSubscriptions.clubId, club.id));
    if (subscription?.status !== 'active') {
      return fail('SUBSCRIPTION_REQUIRED', 'Active subscription required', 'Publishing needs an active Hobbi Pro subscription.');
    }
    const missing: string[] = [];
    if (!activity.locationId) missing.push('locationId');
    if (activity.priceMinor === null) missing.push('price');
    if (activity.defaultCapacity === null) missing.push('defaultCapacity');
    if (missing.length) {
      return new ProblemException({
        status: 422,
        code: 'ACTIVITY_INCOMPLETE',
        title: 'Activity incomplete',
        detail: 'Set a location, a price (0 for free) and a default capacity before publishing.',
        errors: missing.map((key) => ({ path: key, message: 'Required to publish' })),
      });
    }
    const [location] = await this.db
      .select({ id: clubLocations.id })
      .from(clubLocations)
      .where(and(eq(clubLocations.id, activity.locationId!), isNull(clubLocations.archivedAt)));
    if (!location) return fail('INVALID_LOCATION', 'Location archived', 'Choose one of the club’s active locations.');
    const [category] = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, activity.categoryId), eq(categories.active, true)));
    if (!category) return fail('UNKNOWN_CATEGORY', 'Category retired', 'Choose an active category.');
    const [upcoming] = await this.db
      .select({ id: activitySessions.id })
      .from(activitySessions)
      .where(and(eq(activitySessions.activityId, activityId), eq(activitySessions.status, 'scheduled'), sql`${activitySessions.startsAt} > now()`))
      .limit(1);
    if (!upcoming) return fail('NO_UPCOMING_SESSION', 'No upcoming session', 'Add a future session (or a series) before publishing.');
    // Every condition holds on this read: something changed between the two statements.
    return ProblemException.conflict('ACTIVITY_INVALID_STATE', 'The activity changed meanwhile', 'Try publishing again.');
  }

  /** Batched view building: one query per related table, not per row. */
  async views(
    rows: ActivityRow[],
    viewer: Principal | null,
    clubContexts: Map<string, { club: ClubRow; staff: StaffMembership | null }>,
  ): Promise<ActivityView[]> {
    if (rows.length === 0) return [];
    const categoryIds = [...new Set(rows.map((r) => r.categoryId))];
    const locationIds = [...new Set(rows.map((r) => r.locationId).filter((id): id is string => Boolean(id)))];
    const [categoryRows, locationRows] = await Promise.all([
      this.db.select().from(categories).where(inArray(categories.id, categoryIds)),
      locationIds.length ? this.db.select().from(clubLocations).where(inArray(clubLocations.id, locationIds)) : Promise.resolve([] as LocationRow[]),
    ]);
    const missingClubs = [...new Set(rows.map((r) => r.clubId))].filter((id) => !clubContexts.has(id));
    for (const clubId of missingClubs) {
      const club = (await this.clubAccess.findClub(clubId))!;
      clubContexts.set(clubId, { club, staff: viewer ? await this.clubAccess.membership(clubId, viewer.id) : null });
    }
    return Promise.all(
      rows.map(async (row) => {
        const { club, staff } = clubContexts.get(row.clubId)!;
        const category = categoryRows.find((c) => c.id === row.categoryId)!;
        const location = locationRows.find((l) => l.id === row.locationId);
        return {
          id: row.id,
          club: { id: club.id, slug: club.slug, name: club.name, verified: club.verificationStatus === 'verified' },
          category: { id: category.id, slug: category.slug, name: category.name, parentId: category.parentId, sortOrder: category.sortOrder },
          title: row.title,
          description: row.description,
          status: row.status,
          location: location ? toLocationView(location) : null,
          price: row.priceMinor !== null && row.currency ? { amountMinor: row.priceMinor, currency: row.currency } : null,
          defaultCapacity: row.defaultCapacity,
          cover: await this.media.clubImage(row.coverMediaId, viewer),
          publishedAt: row.publishedAt?.toISOString() ?? null,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
          management: hasPermission(staff, 'activities.manage') ? { unpublishedByAdmin: row.unpublishedByAdmin } : null,
        };
      }),
    );
  }
}
