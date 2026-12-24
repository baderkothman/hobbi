import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import {
  CLUB_PERMISSIONS,
  type ClubDashboard,
  type ClubList,
  type ClubSettings,
  type ClubView,
  type CreateLocationRequest,
  type LocationList,
  type LocationView,
  type RegisterClubRequest,
  type UpdateClubRequest,
  type UpdateClubSettingsRequest,
  type UpdateLocationRequest,
} from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { isUniqueViolation } from '../../database/errors.js';
import {
  clubLocations,
  clubFollows,
  clubManagerInvitations,
  clubMemberships,
  clubs,
  clubSettings,
  clubStaff,
  clubSubscriptions,
} from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';
import { MediaService } from '../media/media.service.js';
import { ClubAccess, type ClubRow, type StaffMembership } from './club-access.service.js';
import { toSubscriptionView } from './subscription-view.js';

type LocationRow = typeof clubLocations.$inferSelect;

/** Lowercase ASCII slug from a display name ("Café Élan" → "cafe-elan"). */
export function slugify(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/g, '');
  return base.length >= 3 ? base : `club-${base || 'new'}`.replace(/-+$/g, '');
}

@Injectable()
export class ClubsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly access: ClubAccess,
    private readonly media: MediaService,
  ) {}

  /** BR-CLB-1: a club account registers a club and becomes its owner; settings and an inactive subscription come with it. */
  async register(user: Principal, input: RegisterClubRequest): Promise<ClubView> {
    const explicit = input.slug !== undefined;
    const base = input.slug ?? slugify(input.name);
    for (let attempt = 0; attempt < 20; attempt++) {
      const slug = attempt === 0 ? base : `${base.slice(0, 55)}-${attempt + 1}`;
      try {
        const clubId = await this.db.transaction(async (tx) => {
          const [club] = await tx
            .insert(clubs)
            .values({
              slug,
              name: input.name,
              description: input.description ?? null,
              contactEmail: input.contactEmail ?? null,
              contactPhone: input.contactPhone ?? null,
              website: input.website ?? null,
              createdBy: user.id,
            })
            .returning({ id: clubs.id });
          await tx.insert(clubStaff).values({ clubId: club!.id, userId: user.id, role: 'owner' });
          await tx.insert(clubSettings).values({ clubId: club!.id });
          await tx.insert(clubSubscriptions).values({ clubId: club!.id });
          return club!.id;
        });
        const context = await this.access.require(user, clubId, 'owner');
        return this.toView(context.club, user, context.staff);
      } catch (error) {
        if (!isUniqueViolation(error, 'clubs_slug_uq')) throw error;
        if (explicit) throw ProblemException.conflict('CLUB_SLUG_TAKEN', 'Slug taken', 'Another club already uses this slug.');
      }
    }
    throw ProblemException.conflict('CLUB_SLUG_TAKEN', 'Slug taken', 'Choose a slug explicitly.');
  }

  async getPublic(viewer: Principal | null, clubId: string): Promise<ClubView> {
    const { club, staff } = await this.access.require(viewer, clubId, 'public');
    const [view, membershipMode, explorer] = await Promise.all([
      this.toView(club, viewer, staff),
      this.membershipMode(clubId),
      viewer?.accountType === 'explorer' ? this.explorerRelation(viewer.id, clubId) : Promise.resolve(null),
    ]);
    return { ...view, membershipMode, explorer };
  }

  private async membershipMode(clubId: string): Promise<'open' | 'approval'> {
    const [row] = await this.db.select({ mode: clubSettings.membershipMode }).from(clubSettings).where(eq(clubSettings.clubId, clubId));
    return row?.mode ?? 'approval';
  }

  /**
   * The explorer's own follow and live membership (G-07). A documented read-only exception to the
   * module rule (ARCHITECTURE §4): `club_follows` belongs to social and `club_memberships` to
   * community, both of which depend on this module, so their services can't be injected here.
   * Writes stay in their modules.
   */
  private async explorerRelation(userId: string, clubId: string) {
    const [[follow], [membership]] = await Promise.all([
      this.db
        .select({ muted: clubFollows.muted })
        .from(clubFollows)
        .where(and(eq(clubFollows.userId, userId), eq(clubFollows.clubId, clubId))),
      this.db
        .select({ id: clubMemberships.id, status: clubMemberships.status })
        .from(clubMemberships)
        .where(and(eq(clubMemberships.userId, userId), eq(clubMemberships.clubId, clubId), inArray(clubMemberships.status, ['pending', 'active']))),
    ]);
    return {
      following: !!follow,
      muted: follow?.muted ?? false,
      membership: membership ? { id: membership.id, status: membership.status as 'pending' | 'active' } : null,
    };
  }

  async updateProfile(user: Principal, clubId: string, patch: UpdateClubRequest): Promise<ClubView> {
    await this.access.require(user, clubId, 'club.profile');
    if (patch.logoMediaId) await this.media.assertUsableClubImage(clubId, patch.logoMediaId, 'club_logo');
    if (patch.coverMediaId) await this.media.assertUsableClubImage(clubId, patch.coverMediaId, 'club_cover');
    await this.db
      .update(clubs)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(eq(clubs.id, clubId));
    const { club, staff } = await this.access.require(user, clubId, 'club.profile');
    return this.toView(club, user, staff);
  }

  async listMine(user: Principal): Promise<ClubList> {
    const rows = await this.db
      .select({ club: clubs, role: clubStaff.role, permissions: clubStaff.permissions })
      .from(clubStaff)
      .innerJoin(clubs, eq(clubs.id, clubStaff.clubId))
      .where(and(eq(clubStaff.userId, user.id), isNull(clubs.deletedAt)))
      .orderBy(asc(clubs.name));
    return { data: await Promise.all(rows.map((row) => this.toView(row.club, user, { role: row.role, permissions: row.permissions }))) };
  }

  /** Real data only: sections for bookings, activities and messages arrive with their milestones. */
  async dashboard(user: Principal, clubId: string): Promise<ClubDashboard> {
    const { club, staff } = await this.access.require(user, clubId, 'any');
    const [[managers], [invitations], [locations], [subscription]] = await Promise.all([
      this.db.select({ n: count() }).from(clubStaff).where(eq(clubStaff.clubId, clubId)),
      this.db
        .select({ n: count() })
        .from(clubManagerInvitations)
        .where(
          and(
            eq(clubManagerInvitations.clubId, clubId),
            eq(clubManagerInvitations.status, 'pending'),
            gt(clubManagerInvitations.expiresAt, sql`now()`),
          ),
        ),
      this.db
        .select({ n: count() })
        .from(clubLocations)
        .where(and(eq(clubLocations.clubId, clubId), isNull(clubLocations.archivedAt))),
      this.db.select().from(clubSubscriptions).where(eq(clubSubscriptions.clubId, clubId)).limit(1),
    ]);
    return {
      club: await this.toView(club, user, staff),
      verificationStatus: club.verificationStatus,
      // Q-18: the subscription is owner-only.
      subscription: staff?.role === 'owner' && subscription ? toSubscriptionView(subscription) : null,
      counts: { managers: managers!.n, pendingInvitations: invitations!.n, locations: locations!.n },
    };
  }

  async getSettings(user: Principal, clubId: string): Promise<ClubSettings> {
    await this.access.require(user, clubId, 'club.profile');
    const [row] = await this.db.select().from(clubSettings).where(eq(clubSettings.clubId, clubId)).limit(1);
    return { membershipMode: row?.membershipMode ?? 'approval' };
  }

  async updateSettings(user: Principal, clubId: string, patch: UpdateClubSettingsRequest): Promise<ClubSettings> {
    await this.access.require(user, clubId, 'club.profile');
    await this.db
      .insert(clubSettings)
      .values({ clubId, ...patch })
      .onConflictDoUpdate({ target: clubSettings.clubId, set: { ...patch, updatedAt: sql`now()` } });
    return this.getSettings(user, clubId);
  }

  // -------------------------------------------------------------- locations

  async listLocations(viewer: Principal | null, clubId: string): Promise<LocationList> {
    await this.access.require(viewer, clubId, 'public');
    const rows = await this.db
      .select()
      .from(clubLocations)
      .where(and(eq(clubLocations.clubId, clubId), isNull(clubLocations.archivedAt)))
      .orderBy(asc(clubLocations.name));
    return { data: rows.map(toLocationView) };
  }

  async createLocation(user: Principal, clubId: string, input: CreateLocationRequest): Promise<LocationView> {
    await this.access.require(user, clubId, 'club.profile');
    const [row] = await this.db
      .insert(clubLocations)
      .values({
        clubId,
        name: input.name,
        addressLine1: input.addressLine1,
        addressLine2: input.addressLine2 ?? null,
        city: input.city,
        region: input.region ?? null,
        postalCode: input.postalCode ?? null,
        countryCode: input.countryCode,
        lat: input.location.lat.toFixed(6),
        lng: input.location.lng.toFixed(6),
      })
      .returning();
    return toLocationView(row!);
  }

  async updateLocation(user: Principal, clubId: string, locationId: string, patch: UpdateLocationRequest): Promise<LocationView> {
    await this.access.require(user, clubId, 'club.profile');
    const [row] = await this.db
      .update(clubLocations)
      .set({ ...locationColumns(patch), updatedAt: sql`now()` })
      .where(and(eq(clubLocations.id, locationId), eq(clubLocations.clubId, clubId), isNull(clubLocations.archivedAt)))
      .returning();
    if (!row) throw ProblemException.notFound('No such location.');
    return toLocationView(row);
  }

  /** Archived, not deleted: sessions that used it keep their address (BR-ACT history). */
  async archiveLocation(user: Principal, clubId: string, locationId: string): Promise<void> {
    await this.access.require(user, clubId, 'club.profile');
    const [row] = await this.db
      .update(clubLocations)
      .set({ archivedAt: sql`now()`, updatedAt: sql`now()` })
      .where(and(eq(clubLocations.id, locationId), eq(clubLocations.clubId, clubId), isNull(clubLocations.archivedAt)))
      .returning({ id: clubLocations.id });
    if (!row) throw ProblemException.notFound('No such location.');
  }

  async toView(club: ClubRow, viewer: Principal | null, staff: StaffMembership | null): Promise<ClubView> {
    const [logo, cover] = await Promise.all([
      this.media.clubImage(club.logoMediaId, viewer),
      this.media.clubImage(club.coverMediaId, viewer),
    ]);
    return {
      id: club.id,
      slug: club.slug,
      name: club.name,
      description: club.description,
      contactEmail: club.contactEmail,
      contactPhone: club.contactPhone,
      website: club.website,
      logo,
      cover,
      verified: club.verificationStatus === 'verified',
      createdAt: club.createdAt.toISOString(),
      viewer: staff ? { role: staff.role, permissions: staff.role === 'owner' ? [...CLUB_PERMISSIONS] : staff.permissions } : null,
    };
  }
}

function locationColumns(input: UpdateLocationRequest) {
  const { location, ...rest } = input;
  return {
    ...rest,
    ...(location ? { lat: location.lat.toFixed(6), lng: location.lng.toFixed(6) } : {}),
  };
}

export function toLocationView(row: LocationRow): LocationView {
  return {
    id: row.id,
    name: row.name,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    city: row.city,
    region: row.region,
    postalCode: row.postalCode,
    countryCode: row.countryCode,
    location: { lat: Number(row.lat), lng: Number(row.lng) },
    createdAt: row.createdAt.toISOString(),
  };
}
