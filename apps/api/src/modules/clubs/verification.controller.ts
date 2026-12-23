import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiParam } from '@nestjs/swagger';
import {
  AdminSubscriptionPage,
  AdminSubscriptionQuery,
  AdminVerificationQuery,
  AdminVerificationRequestPage,
  AdminVerificationRequestView,
  DecisionReasonRequest,
  RequestInfoRequest,
  RespondToInfoRequest,
  SetSubscriptionRequest,
  SubmitVerificationRequest,
  SubscriptionView,
  Uuid,
  VerificationStatusView,
} from '@hobbi/validation';
import { RequestId } from '../../common/http/request-id.decorator.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { AdminPolicy } from '../admin/admin.policy.js';
import type { Principal } from '../auth/principal.js';
import { SubscriptionsService } from './subscriptions.service.js';
import { VerificationService } from './verification.service.js';

const uuidParam = (name: string, description: string) => ApiParam({ name, description, schema: { type: 'string', format: 'uuid' } });
const OWNER_ERRORS = { 403: '`FORBIDDEN`: not the club owner', 404: '`NOT_FOUND`: no such club' };
const ADMIN = 'Platform admins only (BR-ADM-1). Writes are audit-logged in the same transaction (BR-ADM-2).';

@Controller({ path: 'clubs/:clubId' })
export class ClubVerificationController {
  constructor(
    private readonly verification: VerificationService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  @Post('verification-requests')
  @Can.Anyone()
  @uuidParam('clubId', 'Club id')
  @ApiEndpoint({
    tag: 'Verification',
    operationId: 'verification.submit',
    summary: 'Submit the club for verification',
    description:
      'Upload each document first (`POST /v1/media/uploads` with purpose `verification_document` and this `clubId`, then complete it), then submit their ids. One open request at a time; documents are visible only to the owner and platform admins (BR-CLB-6). Only verified clubs can publish bookable activities.',
    auth: 'required',
    access: 'The club owner only.',
    success: { status: 201, description: 'Submitted; the club is now `pending`', schema: VerificationStatusView },
    errors: { ...OWNER_ERRORS, 409: '`VERIFICATION_ALREADY_OPEN` or `VERIFICATION_NOT_ALLOWED` (already verified)', 422: '`INVALID_DOCUMENT`' },
  })
  submit(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Body({ schema: SubmitVerificationRequest }) body: SubmitVerificationRequest,
  ) {
    return this.verification.submit(user, clubId, body);
  }

  @Get('verification')
  @Can.Anyone()
  @uuidParam('clubId', 'Club id')
  @ApiEndpoint({
    tag: 'Verification',
    operationId: 'verification.getStatus',
    summary: 'Get the club’s verification status',
    description: 'Current status, the open request (with any information the admins asked for) and up to five earlier requests.',
    auth: 'required',
    access: 'The club owner only.',
    success: { status: 200, description: 'Verification status', schema: VerificationStatusView },
    errors: OWNER_ERRORS,
  })
  status(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string) {
    return this.verification.status(user, clubId);
  }

  @Get('subscription')
  @Can.Anyone()
  @uuidParam('clubId', 'Club id')
  @ApiEndpoint({
    tag: 'Subscriptions',
    operationId: 'subscriptions.get',
    summary: 'Get the club’s subscription status',
    description:
      'Status of the club’s single Pro subscription. Until a billing provider is chosen (Q-07), platform admins set it; there is no self-service checkout yet.',
    auth: 'required',
    access: 'The club owner only (Q-18).',
    success: { status: 200, description: 'Subscription', schema: SubscriptionView },
    errors: OWNER_ERRORS,
  })
  subscription(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string) {
    return this.subscriptions.get(user, clubId);
  }
}

@Controller({ path: 'verification-requests' })
export class VerificationResponsesController {
  constructor(private readonly verification: VerificationService) {}

  @Post(':requestId/responses')
  @Can.Anyone()
  @uuidParam('requestId', 'Verification request id')
  @ApiEndpoint({
    tag: 'Verification',
    operationId: 'verification.respondToInfoRequest',
    summary: 'Answer a request for more information',
    description: 'Adds a note and optionally more documents; the request returns to review and the club to `pending`.',
    auth: 'required',
    access: 'The club owner only; other accounts get 404.',
    success: { status: 200, description: 'Verification status', schema: VerificationStatusView },
    errors: { 403: '`FORBIDDEN`: club staff but not the owner', 404: '`NOT_FOUND`', 409: '`REQUEST_NOT_OPEN`', 422: '`INVALID_DOCUMENT`' },
  })
  respond(
    @CurrentUser() user: Principal,
    @Param('requestId', { schema: Uuid }) requestId: string,
    @Body({ schema: RespondToInfoRequest }) body: RespondToInfoRequest,
  ) {
    return this.verification.respond(user, requestId, body);
  }
}

@Controller({ path: 'admin' })
@Can(AdminPolicy, 'access')
export class AdminClubsController {
  constructor(
    private readonly verification: VerificationService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  @Get('verification-requests')
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.listVerificationRequests',
    summary: 'List club verification requests',
    description: 'Oldest first; defaults to `submitted` (awaiting review). Cursor-paginated. Document links are only in the single-request view.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'A page of requests', schema: AdminVerificationRequestPage },
  })
  list(@Query({ schema: AdminVerificationQuery }) query: AdminVerificationQuery) {
    return this.verification.adminList(query);
  }

  @Get('verification-requests/:requestId')
  @uuidParam('requestId', 'Verification request id')
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.getVerificationRequest',
    summary: 'Review a verification request',
    description: 'The request with short-lived links to its documents. Every view is audit-logged (BR-ADM-4).',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The request', schema: AdminVerificationRequestView },
    errors: { 404: '`NOT_FOUND`' },
  })
  get(@CurrentUser() admin: Principal, @Param('requestId', { schema: Uuid }) requestId: string, @RequestId() rid?: string) {
    return this.verification.adminGet(admin, requestId, rid);
  }

  @Post('verification-requests/:requestId/approve')
  @uuidParam('requestId', 'Verification request id')
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.approveVerification',
    summary: 'Approve club verification',
    description: 'The club becomes `verified` (BR-CLB-7). Only `submitted` requests can be decided.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The decided request', schema: AdminVerificationRequestView },
    errors: { 404: '`NOT_FOUND`', 409: '`REQUEST_NOT_OPEN`' },
  })
  approve(@CurrentUser() admin: Principal, @Param('requestId', { schema: Uuid }) requestId: string, @RequestId() rid?: string) {
    return this.verification.approve(admin, requestId, rid);
  }

  @Post('verification-requests/:requestId/reject')
  @uuidParam('requestId', 'Verification request id')
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.rejectVerification',
    summary: 'Reject club verification',
    description: 'The club becomes `rejected` and may submit a new request (BR-CLB-7). A reason is required and shown to the owner.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The decided request', schema: AdminVerificationRequestView },
    errors: { 404: '`NOT_FOUND`', 409: '`REQUEST_NOT_OPEN`' },
  })
  reject(
    @CurrentUser() admin: Principal,
    @Param('requestId', { schema: Uuid }) requestId: string,
    @Body({ schema: DecisionReasonRequest }) body: DecisionReasonRequest,
    @RequestId() rid?: string,
  ) {
    return this.verification.reject(admin, requestId, body.reason, rid);
  }

  @Post('verification-requests/:requestId/request-info')
  @uuidParam('requestId', 'Verification request id')
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.requestVerificationInfo',
    summary: 'Ask the club for more information',
    description: 'The request and club become `needs_info`; the owner answers with `POST /v1/verification-requests/{requestId}/responses`.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The request', schema: AdminVerificationRequestView },
    errors: { 404: '`NOT_FOUND`', 409: '`REQUEST_NOT_OPEN`' },
  })
  requestInfo(
    @CurrentUser() admin: Principal,
    @Param('requestId', { schema: Uuid }) requestId: string,
    @Body({ schema: RequestInfoRequest }) body: RequestInfoRequest,
    @RequestId() rid?: string,
  ) {
    return this.verification.requestInfo(admin, requestId, body.note, rid);
  }

  @Get('subscriptions')
  @ApiEndpoint({
    tag: 'Subscriptions',
    operationId: 'subscriptions.listAll',
    summary: 'Monitor club subscriptions',
    description: 'Every club’s subscription status, filterable by `status`. Cursor-paginated.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'A page of subscriptions', schema: AdminSubscriptionPage },
  })
  listSubscriptions(@Query({ schema: AdminSubscriptionQuery }) query: AdminSubscriptionQuery) {
    return this.subscriptions.listAll(query);
  }

  @Put('clubs/:clubId/subscription')
  @uuidParam('clubId', 'Club id')
  @ApiEndpoint({
    tag: 'Subscriptions',
    operationId: 'subscriptions.setStatus',
    summary: 'Set a club’s subscription status',
    description:
      'Until a billing provider is chosen (Q-07), admins record the subscription status manually. A note is required; the change and its previous value are audit-logged. Independent of verification (BR-CLB-5).',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The subscription', schema: SubscriptionView },
    errors: { 404: '`NOT_FOUND`' },
  })
  setSubscription(
    @CurrentUser() admin: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Body({ schema: SetSubscriptionRequest }) body: SetSubscriptionRequest,
    @RequestId() rid?: string,
  ) {
    return this.subscriptions.setStatus(admin, clubId, body, rid);
  }
}
