import { Global, Inject, Injectable, Module } from '@nestjs/common';
import type { ClubPermission } from '@hobbi/validation';
import { and, eq, isNull } from 'drizzle-orm';
import { ProblemException } from '../../common/http/problem.exception.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { clubs, clubStaff } from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';

export type ClubRow = typeof clubs.$inferSelect;
export interface StaffMembership {
  role: 'owner' | 'manager';
  permissions: ClubPermission[];
}

/** What a route needs: a permission, the owner, any staff role, or nothing beyond visibility. */
export type ClubNeed = ClubPermission | 'owner' | 'any' | 'public';

export interface ClubContext {
  club: ClubRow;
  staff: StaffMembership | null;
}

export function hasPermission(staff: StaffMembership | null, permission: ClubPermission): boolean {
  return staff !== null && (staff.role === 'owner' || staff.permissions.includes(permission));
}

/**
 * The one authorization path for club-scoped work (D-003). Every check reads the database, so a
 * removed manager loses access on their next request. Answers 404 when the club does not exist
 * (or is suspended and the caller is not its staff), 403 when it exists but the caller lacks the
 * role or permission. Child resources resolve their club from their own row, then call this.
 */
@Injectable()
export class ClubAccess {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async require(user: Principal | null, clubId: string, need: ClubNeed): Promise<ClubContext> {
    const club = await this.findClub(clubId);
    if (!club) throw ProblemException.notFound('No such club.');
    const staff = user ? await this.membership(clubId, user.id) : null;
    if (club.status === 'suspended' && !staff) throw ProblemException.notFound('No such club.');
    if (need === 'public') return { club, staff };
    if (!staff) throw ProblemException.forbidden('Only this club’s staff can do this.');
    if (need === 'owner' && staff.role !== 'owner') throw ProblemException.forbidden('Only the club owner can do this.');
    if (need !== 'owner' && need !== 'any' && !hasPermission(staff, need)) {
      throw ProblemException.forbidden(`This needs the "${need}" permission.`);
    }
    return { club, staff };
  }

  async findClub(clubId: string): Promise<ClubRow | null> {
    const [row] = await this.db
      .select()
      .from(clubs)
      .where(and(eq(clubs.id, clubId), isNull(clubs.deletedAt)))
      .limit(1);
    return row ?? null;
  }

  async membership(clubId: string, userId: string): Promise<StaffMembership | null> {
    const [row] = await this.db
      .select({ role: clubStaff.role, permissions: clubStaff.permissions })
      .from(clubStaff)
      .where(and(eq(clubStaff.clubId, clubId), eq(clubStaff.userId, userId)))
      .limit(1);
    return row ?? null;
  }
}

@Global()
@Module({ providers: [ClubAccess], exports: [ClubAccess] })
export class ClubAccessModule {}
