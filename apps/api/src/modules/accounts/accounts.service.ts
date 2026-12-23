import { Injectable, Logger } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type {
  DeletionStatus,
  InterestsResponse,
  MeResponse,
  UpdateMeRequest,
} from '@hobbi/validation';
import { AppConfig } from '../../common/config/app-config.module.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { AuthService, type CurrentAuth } from '../auth/auth.service.js';
import type { Principal } from '../auth/principal.js';
import { UsersRepository } from '../auth/users.repository.js';
import { CategoriesService } from '../categories/categories.service.js';
import { MediaService } from '../media/media.service.js';
import { AccountsRepository, type AccountRow } from './accounts.repository.js';

const DAY_MS = 86_400_000;

@Injectable()
export class AccountsService {
  private readonly logger = new Logger(AccountsService.name);

  constructor(
    private readonly accounts: AccountsRepository,
    private readonly categories: CategoriesService,
    private readonly users: UsersRepository,
    private readonly hasher: PasswordHasher,
    private readonly auth: AuthService,
    private readonly config: AppConfig,
    private readonly media: MediaService,
  ) {}

  async getMe(principal: Principal): Promise<MeResponse> {
    const account = await this.accounts.findAccount(principal.id);
    if (!account) throw ProblemException.notFound();
    return this.toMe(account);
  }

  async updateMe(principal: Principal, patch: UpdateMeRequest): Promise<MeResponse> {
    if (patch.avatarMediaId) await this.media.assertUsableAvatar(principal.id, patch.avatarMediaId);
    await this.accounts.updateProfile(principal.id, patch);
    return this.getMe(principal);
  }

  /** BR-ACC-10: a set of active categories, replaced as a whole (idempotent). */
  async replaceInterests(principal: Principal, categoryIds: string[]): Promise<InterestsResponse> {
    const known = await this.categories.activeIds(categoryIds);
    const unknown = categoryIds.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new ProblemException({
        status: 422,
        code: 'UNKNOWN_CATEGORY',
        title: 'Unknown category',
        detail: 'One or more categories do not exist or are no longer offered.',
        errors: unknown.map((id) => ({ path: 'body.categoryIds', message: `Unknown category ${id}` })),
      });
    }
    await this.accounts.replaceInterests(principal.id, categoryIds);
    return { data: await this.accounts.listInterests(principal.id) };
  }

  /**
   * BR-ACC-8: needs the current password; the account becomes `pending_deletion` and every other
   * session ends. Anonymization follows after the grace period unless the request is cancelled.
   * BR-ACC-9 (club owners with future approved bookings) is enforced once bookings exist (M5).
   */
  async requestDeletion(principal: Principal, current: CurrentAuth, password: string): Promise<DeletionStatus> {
    const credentials = await this.users.findCredentialsById(principal.id);
    if (!credentials || !(await this.hasher.verify(password, credentials.passwordHash ?? undefined))) {
      throw ProblemException.businessRule('INVALID_CREDENTIALS', 'Password is incorrect');
    }
    // Q-24: a club needs an owner; ownership transfer is a support process (Q-19).
    if ((await this.accounts.ownedClubCount(principal.id)) > 0) {
      throw ProblemException.conflict(
        'OWNS_CLUBS',
        'Account owns clubs',
        'Transfer or close your clubs through support before deleting your account.',
      );
    }
    const requestedAt = await this.accounts.markPendingDeletion(principal.id);
    if (!requestedAt) {
      throw ProblemException.conflict('DELETION_ALREADY_REQUESTED', 'Deletion already requested');
    }
    await this.auth.revokeOtherSessions(principal, current);
    this.logger.log({ msg: 'account deletion requested', userId: principal.id });
    return this.deletionStatus(requestedAt);
  }

  async cancelDeletion(principal: Principal): Promise<void> {
    await this.accounts.cancelDeletion(principal.id);
  }

  /** The scheduled sweep (and tests) call this. Returns how many accounts were anonymized. */
  async anonymizeDueAccounts(): Promise<number> {
    let total = 0;
    for (;;) {
      const { ids, storageKeys } = await this.accounts.anonymizeDue(this.config.env.ACCOUNT_DELETION_GRACE_DAYS);
      await this.media.deleteObjects(storageKeys);
      total += ids.length;
      for (const id of ids) this.logger.log({ msg: 'account anonymized', userId: id });
      if (ids.length === 0) return total;
    }
  }

  private deletionStatus(requestedAt: Date): DeletionStatus {
    return {
      status: 'pending_deletion',
      requestedAt: requestedAt.toISOString(),
      scheduledFor: new Date(requestedAt.getTime() + this.config.env.ACCOUNT_DELETION_GRACE_DAYS * DAY_MS).toISOString(),
    };
  }

  private async toMe(account: AccountRow): Promise<MeResponse> {
    return {
      id: account.id,
      email: account.email,
      accountType: account.accountType,
      status: account.status,
      displayName: account.displayName,
      username: account.username,
      bio: account.bio,
      phone: account.phone,
      dateOfBirth: account.dateOfBirth,
      city: account.city,
      location: account.lat !== null && account.lng !== null ? { lat: Number(account.lat), lng: Number(account.lng) } : null,
      interests: await this.accounts.listInterests(account.id),
      avatar: await this.media.avatarFor(account.id, account.avatarMediaId),
      deletion:
        account.status === 'pending_deletion' && account.deletionRequestedAt
          ? this.deletionStatus(account.deletionRequestedAt)
          : null,
      createdAt: account.createdAt.toISOString(),
    };
  }
}
