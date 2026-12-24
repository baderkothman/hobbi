import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Mailer } from '@nestjs/mail';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import {
  CLUB_PERMISSIONS,
  type ClubPermission,
  type ClubView,
  type InvitationList,
  type InvitationView,
  type InviteManagerRequest,
  type ManagerList,
} from '@hobbi/validation';
import { AppConfig } from '../../common/config/app-config.module.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { isUniqueViolation } from '../../database/errors.js';
import { clubManagerInvitations, clubStaff, userProfiles, users } from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { ClubAccess } from './club-access.service.js';
import { ClubsService } from './clubs.service.js';

const INVITATION_TTL_MS = 7 * 86_400_000;
const hashToken = (token: string) => createHash('sha256').update(token).digest('base64url');

type InvitationRow = typeof clubManagerInvitations.$inferSelect;

@Injectable()
export class StaffService {
  private readonly logger = new Logger(StaffService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly access: ClubAccess,
    private readonly clubs: ClubsService,
    private readonly mailer: Mailer,
    private readonly config: AppConfig,
    private readonly realtime: RealtimeService,
  ) {}

  async listManagers(user: Principal, clubId: string): Promise<ManagerList> {
    await this.access.require(user, clubId, 'any');
    const rows = await this.db
      .select({
        userId: clubStaff.userId,
        displayName: userProfiles.displayName,
        role: clubStaff.role,
        permissions: clubStaff.permissions,
        since: clubStaff.createdAt,
      })
      .from(clubStaff)
      .innerJoin(userProfiles, eq(userProfiles.userId, clubStaff.userId))
      .where(eq(clubStaff.clubId, clubId))
      .orderBy(sql`${clubStaff.role} = 'owner' DESC`, asc(clubStaff.createdAt));
    return {
      data: rows.map((row) => ({
        ...row,
        permissions: row.role === 'owner' ? [...CLUB_PERMISSIONS] : row.permissions,
        since: row.since.toISOString(),
      })),
    };
  }

  /** Owner only (Q-18). The owner's own permissions are implicit and cannot be edited. */
  async updatePermissions(user: Principal, clubId: string, targetUserId: string, permissions: ClubPermission[]): Promise<ManagerList> {
    await this.access.require(user, clubId, 'owner');
    const target = await this.access.membership(clubId, targetUserId);
    if (!target) throw ProblemException.notFound('No such manager.');
    if (target.role === 'owner') {
      throw ProblemException.conflict('CANNOT_CHANGE_OWNER', 'The owner has every permission');
    }
    await this.db
      .update(clubStaff)
      .set({ permissions })
      .where(and(eq(clubStaff.clubId, clubId), eq(clubStaff.userId, targetUserId)));
    // Losing `messaging` leaves the club inbox room at once, as removal does (BR-CLB-4).
    await this.realtime.syncClubRooms(targetUserId);
    return this.listManagers(user, clubId);
  }

  /** The owner removes a manager, or a manager leaves (BR-CLB-4: effective immediately). The owner cannot leave (Q-19). */
  async removeManager(user: Principal, clubId: string, targetUserId: string): Promise<void> {
    const { staff } = await this.access.require(user, clubId, 'any');
    const target = await this.access.membership(clubId, targetUserId);
    if (!target) throw ProblemException.notFound('No such manager.');
    if (target.role === 'owner') {
      throw ProblemException.conflict('OWNER_CANNOT_LEAVE', 'The owner cannot be removed', 'Ownership transfer is handled by support (Q-19).');
    }
    if (staff!.role !== 'owner' && targetUserId !== user.id) {
      throw ProblemException.forbidden('Only the owner can remove other managers.');
    }
    await this.db.delete(clubStaff).where(and(eq(clubStaff.clubId, clubId), eq(clubStaff.userId, targetUserId)));
    // BR-CLB-4: the realtime inbox room goes with the role, immediately.
    await this.realtime.syncClubRooms(targetUserId);
  }

  /** BR-CLB-3: emails a single-use link valid for 7 days. The token is stored only as a hash. */
  async invite(user: Principal, clubId: string, input: InviteManagerRequest): Promise<InvitationView> {
    const { club } = await this.access.require(user, clubId, 'owner');
    const [existing] = await this.db
      .select({ userId: clubStaff.userId })
      .from(clubStaff)
      .innerJoin(users, eq(users.id, clubStaff.userId))
      .where(and(eq(clubStaff.clubId, clubId), eq(sql`lower(${users.email})`, input.email)))
      .limit(1);
    if (existing) throw ProblemException.conflict('ALREADY_STAFF', 'Already on the team');

    const token = randomBytes(24).toString('base64url');
    let row: InvitationRow;
    try {
      [row] = (await this.db
        .insert(clubManagerInvitations)
        .values({
          clubId,
          email: input.email,
          permissions: input.permissions,
          tokenHash: hashToken(token),
          invitedBy: user.id,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        })
        .returning()) as [InvitationRow];
    } catch (error) {
      if (isUniqueViolation(error, 'club_invitations_one_pending_uq')) {
        throw ProblemException.conflict('INVITATION_EXISTS', 'Already invited', 'Revoke the pending invitation to send a new one.');
      }
      throw error;
    }

    const url = new URL(this.config.env.CLUB_INVITATION_URL);
    url.searchParams.set('token', token);
    await this.mailer.send({
      to: input.email,
      subject: `You're invited to help manage ${club.name} on Hobbi`,
      text: [
        `${user.displayName} invited you to manage ${club.name} on Hobbi.`,
        '',
        'Accept the invitation with a Hobbi club account that uses this email address (the link works once, for 7 days):',
        url.toString(),
        '',
        'If you were not expecting this, ignore this email.',
      ].join('\n'),
    });
    this.logger.log({ msg: 'manager invited', clubId, invitationId: row.id });
    return toInvitationView(row);
  }

  async listInvitations(user: Principal, clubId: string): Promise<InvitationList> {
    await this.access.require(user, clubId, 'owner');
    const rows = await this.db
      .select()
      .from(clubManagerInvitations)
      .where(eq(clubManagerInvitations.clubId, clubId))
      .orderBy(desc(clubManagerInvitations.createdAt))
      .limit(100);
    return { data: rows.map(toInvitationView) };
  }

  async revokeInvitation(user: Principal, clubId: string, invitationId: string): Promise<void> {
    await this.access.require(user, clubId, 'owner');
    const [row] = await this.db
      .update(clubManagerInvitations)
      .set({ status: 'revoked', decidedAt: sql`now()` })
      .where(
        and(
          eq(clubManagerInvitations.id, invitationId),
          eq(clubManagerInvitations.clubId, clubId),
          eq(clubManagerInvitations.status, 'pending'),
        ),
      )
      .returning({ id: clubManagerInvitations.id });
    if (!row) throw ProblemException.notFound('No pending invitation with this id.');
  }

  /**
   * A club account whose email matches accepts (Q-01b). The invitation row is locked, checked and
   * consumed in one transaction, so concurrent accepts of one token produce exactly one manager.
   */
  async accept(user: Principal, token: string): Promise<ClubView> {
    const clubId = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(clubManagerInvitations)
        .where(eq(clubManagerInvitations.tokenHash, hashToken(token)))
        .for('update')
        .limit(1);
      if (!row || row.status !== 'pending' || row.expiresAt.getTime() <= Date.now()) {
        throw ProblemException.businessRule('INVITATION_INVALID', 'Invitation invalid or expired', 'Ask the club owner for a new invitation.');
      }
      if (row.email.toLowerCase() !== user.email.toLowerCase()) {
        throw new ProblemException({
          status: 403,
          code: 'INVITATION_EMAIL_MISMATCH',
          title: 'Invitation is for another email address',
          detail: 'Sign in with the club account that uses the invited email address.',
        });
      }
      try {
        await tx.insert(clubStaff).values({ clubId: row.clubId, userId: user.id, role: 'manager', permissions: row.permissions });
      } catch (error) {
        if (isUniqueViolation(error)) throw ProblemException.conflict('ALREADY_STAFF', 'Already on the team');
        throw error;
      }
      await tx
        .update(clubManagerInvitations)
        .set({ status: 'accepted', acceptedBy: user.id, decidedAt: sql`now()` })
        .where(eq(clubManagerInvitations.id, row.id));
      return row.clubId;
    });
    await this.realtime.syncClubRooms(user.id);
    const { club, staff } = await this.access.require(user, clubId, 'any');
    return this.clubs.toView(club, user, staff);
  }
}

function toInvitationView(row: InvitationRow): InvitationView {
  const expired = row.status === 'pending' && row.expiresAt.getTime() <= Date.now();
  return {
    id: row.id,
    email: row.email,
    permissions: row.permissions,
    status: expired ? 'expired' : row.status,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}
