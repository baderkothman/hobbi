import { Body, Controller, Delete, Get, Patch, Post, Put } from '@nestjs/common';
import { CurrentSession, CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  DeletionStatus,
  InterestsResponse,
  MeResponse,
  ReplaceInterestsRequest,
  RequestDeletionRequest,
  UpdateMeRequest,
} from '@hobbi/validation';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { CredentialAttempt } from '../../common/throttling/throttling.module.js';
import { AllowPendingDeletion } from '../auth/account-status.interceptor.js';
import type { CurrentAuth } from '../auth/auth.service.js';
import type { Principal } from '../auth/principal.js';
import { AccountPolicy } from './account.policy.js';
import { AccountsService } from './accounts.service.js';

const OWN = 'Any signed-in account, on its own profile only.';

@Controller({ path: 'me' })
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get()
  @Can.Anyone()
  @AllowPendingDeletion()
  @ApiEndpoint({
    tag: 'Accounts',
    operationId: 'accounts.getMe',
    summary: 'Get my account',
    description:
      'The signed-in account with its private fields (date of birth, phone) and interests. While a deletion is pending, `deletion` says when the account will be anonymized.',
    auth: 'required',
    access: `${OWN} Also available while the account is pending deletion.`,
    success: { status: 200, description: 'My account', schema: MeResponse },
  })
  getMe(@CurrentUser() user: Principal): Promise<MeResponse> {
    return this.accounts.getMe(user);
  }

  @Patch()
  @Can.Anyone()
  @ApiEndpoint({
    tag: 'Accounts',
    operationId: 'accounts.updateMe',
    summary: 'Update my profile',
    description: [
      'Partial update: omitted fields are unchanged; `null` clears a nullable field.',
      '',
      '**Rules:** usernames are unique (case-insensitive) and use 3–30 letters, digits, dots or underscores. Phone numbers use E.164; clubs see them only on approved bookings (BR-BKG-9). Email and date of birth cannot be changed here. `avatarMediaId` must be your own upload with purpose `avatar` that passed validation; it is shown to others once moderation approves it.',
    ].join('\n'),
    auth: 'required',
    access: OWN,
    success: { status: 200, description: 'The updated account', schema: MeResponse },
    errors: { 409: '`USERNAME_TAKEN`', 422: '`INVALID_AVATAR`' },
  })
  updateMe(@CurrentUser() user: Principal, @Body({ schema: UpdateMeRequest }) body: UpdateMeRequest): Promise<MeResponse> {
    return this.accounts.updateMe(user, body);
  }

  @Put('interests')
  @Can(AccountPolicy, 'manageInterests')
  @ApiEndpoint({
    tag: 'Accounts',
    operationId: 'accounts.replaceInterests',
    summary: 'Set my interests (onboarding)',
    description:
      'Replaces the whole set with up to 20 active categories from `GET /v1/categories`; an empty list clears it. Idempotent. Interests drive recommendations (BR-ACC-10).',
    auth: 'required',
    access: 'Explorer accounts only, on their own interests. Club and admin accounts get 403.',
    success: { status: 200, description: 'My interests', schema: InterestsResponse },
    errors: { 422: '`UNKNOWN_CATEGORY`: a category does not exist or is inactive' },
  })
  replaceInterests(
    @CurrentUser() user: Principal,
    @Body({ schema: ReplaceInterestsRequest }) body: ReplaceInterestsRequest,
  ): Promise<InterestsResponse> {
    return this.accounts.replaceInterests(user, body.categoryIds);
  }

  @Post('deletion')
  @Can(AccountPolicy, 'requestDeletion')
  @CredentialAttempt()
  @ApiEndpoint({
    tag: 'Accounts',
    operationId: 'accounts.requestDeletion',
    summary: 'Request deletion of my account',
    description: [
      'Requires the current password. The account becomes `pending_deletion`, every other session and native sign-in ends, and the account is anonymized when the grace period (14 days, Q-08) ends, unless the request is cancelled.',
      '',
      'While pending, the account can still sign in, but only to read its profile, cancel the deletion, and manage sessions; other routes answer 403 `ACCOUNT_PENDING_DELETION` (BR-ACC-8).',
    ].join('\n'),
    auth: 'required',
    access: `${OWN} Explorer and club accounts; admin accounts get 403.`,
    success: { status: 200, description: 'Deletion scheduled', schema: DeletionStatus },
    errors: {
      409: '`DELETION_ALREADY_REQUESTED`, or `OWNS_CLUBS` while the account owns a club (Q-24)',
      422: '`INVALID_CREDENTIALS`: the password is wrong',
    },
  })
  requestDeletion(
    @CurrentUser() user: Principal,
    @CurrentSession() session: CurrentAuth,
    @Body({ schema: RequestDeletionRequest }) body: RequestDeletionRequest,
  ): Promise<DeletionStatus> {
    return this.accounts.requestDeletion(user, session, body.password);
  }

  @Delete('deletion')
  @Can.Anyone()
  @AllowPendingDeletion()
  @ApiEndpoint({
    tag: 'Accounts',
    operationId: 'accounts.cancelDeletion',
    summary: 'Cancel my pending account deletion',
    description:
      'Restores the account to `active` during the grace period. Idempotent: answers 204 when no deletion is pending. Sessions ended by the request stay ended.',
    auth: 'required',
    access: `${OWN} Available while the account is pending deletion.`,
    success: { status: 204, description: 'No deletion is pending any more' },
  })
  async cancelDeletion(@CurrentUser() user: Principal): Promise<void> {
    await this.accounts.cancelDeletion(user);
  }
}
