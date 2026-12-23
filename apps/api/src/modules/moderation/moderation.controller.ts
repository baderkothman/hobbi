import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiParam } from '@nestjs/swagger';
import {
  EscalateCaseRequest,
  ModerationCasePage,
  ModerationCaseQuery,
  ModerationCaseView,
  RejectCaseRequest,
  Uuid,
} from '@hobbi/validation';
import { RequestId } from '../../common/http/request-id.decorator.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { AdminPolicy } from '../admin/admin.policy.js';
import type { Principal } from '../auth/principal.js';
import { ModerationService } from './moderation.service.js';

const ADMIN = 'Platform admins only (BR-ADM-1). Writes are audit-logged in the same transaction (BR-ADM-2).';
const CASE_ID = { name: 'caseId', description: 'Moderation case id', schema: { type: 'string', format: 'uuid' } } as const;

@Controller({ path: 'admin/moderation-cases' })
@Can(AdminPolicy, 'access')
export class ModerationController {
  constructor(private readonly moderation: ModerationService) {}

  @Get()
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.listModerationCases',
    summary: 'List the media moderation queue',
    description:
      'Oldest first. Defaults to open and escalated cases; filter with `status` and `kind` (`initial` or `appeal`). Cursor-paginated. Each case carries a short-lived link to the media for review.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'A page of cases', schema: ModerationCasePage },
  })
  list(@Query({ schema: ModerationCaseQuery }) query: ModerationCaseQuery) {
    return this.moderation.list(query);
  }

  @Get(':caseId')
  @ApiParam(CASE_ID)
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.getModerationCase',
    summary: 'Get a moderation case',
    description: 'The case, its media metadata and a short-lived review link.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The case', schema: ModerationCaseView },
    errors: { 404: '`NOT_FOUND`' },
  })
  get(@Param('caseId', { schema: Uuid }) caseId: string) {
    return this.moderation.get(caseId);
  }

  @Post(':caseId/approve')
  @ApiParam(CASE_ID)
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.approveModerationCase',
    summary: 'Approve the media',
    description: 'The media becomes visible where it is used. Allowed on open or escalated cases.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The decided case', schema: ModerationCaseView },
    errors: { 404: '`NOT_FOUND`', 409: '`CASE_NOT_OPEN`: already decided' },
  })
  approve(@CurrentUser() admin: Principal, @Param('caseId', { schema: Uuid }) caseId: string, @RequestId() requestId?: string) {
    return this.moderation.approve(admin, caseId, requestId);
  }

  @Post(':caseId/reject')
  @ApiParam(CASE_ID)
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.rejectModerationCase',
    summary: 'Reject the media',
    description:
      'The media stays private to its owner, who may appeal once (an appeal case). Rejecting an appeal is final; unappealed rejected media is deleted after the appeal window. A reason is required.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The decided case', schema: ModerationCaseView },
    errors: { 404: '`NOT_FOUND`', 409: '`CASE_NOT_OPEN`: already decided' },
  })
  reject(
    @CurrentUser() admin: Principal,
    @Param('caseId', { schema: Uuid }) caseId: string,
    @Body({ schema: RejectCaseRequest }) body: RejectCaseRequest,
    @RequestId() requestId?: string,
  ) {
    return this.moderation.reject(admin, caseId, body.reason, requestId);
  }

  @Post(':caseId/escalate')
  @ApiParam(CASE_ID)
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.escalateModerationCase',
    summary: 'Escalate for a second review',
    description: 'Moves an open case to the escalated queue with a note (Q-15). Escalated cases can still be approved or rejected.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The escalated case', schema: ModerationCaseView },
    errors: { 404: '`NOT_FOUND`', 409: '`CASE_NOT_OPEN`: not open' },
  })
  escalate(
    @CurrentUser() admin: Principal,
    @Param('caseId', { schema: Uuid }) caseId: string,
    @Body({ schema: EscalateCaseRequest }) body: EscalateCaseRequest,
    @RequestId() requestId?: string,
  ) {
    return this.moderation.escalate(admin, caseId, body.note, requestId);
  }
}
