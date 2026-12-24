import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Idempotent } from '@nestjs/idempotency';
import { ApiParam } from '@nestjs/swagger';
import {
  AdminCampaignsQuery,
  CampaignPage,
  CampaignsQuery,
  CampaignView,
  CreateCampaignRequest,
  SendCampaignRequest,
  UpdateCampaignRequest,
  Uuid,
} from '@hobbi/validation';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { AdminPolicy } from '../admin/admin.policy.js';
import type { Principal } from '../auth/principal.js';
import { CampaignsPolicy } from './campaigns.policy.js';
import { CampaignsService } from './campaigns.service.js';

const MANAGERS = 'Staff with `campaigns.manage` of the club (BR-CMP-1).';
const CAMPAIGN = ApiParam({ name: 'campaignId', description: 'Campaign id', schema: { type: 'string', format: 'uuid' } });
const NOT_FOUND = '`NOT_FOUND`: no such campaign of a club you staff';

@Controller({ path: 'clubs/:clubId/campaigns' })
export class ClubCampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Post()
  @Can(CampaignsPolicy, 'clubAccount')
  @ApiParam({ name: 'clubId', description: 'Club id', schema: { type: 'string', format: 'uuid' } })
  @ApiEndpoint({
    tag: 'Campaigns',
    operationId: 'campaigns.create',
    summary: 'Create a campaign draft',
    description:
      'A push and in-app message to an audience (Q-16): `announcement`, `promotion` or `activity_reminder` (BR-CMP-1). Title up to 80 characters, text up to 500. A reminder goes to the participants of one upcoming session (Q-56). Needs an active club and an active subscription (Q-07).',
    auth: 'required',
    access: MANAGERS,
    success: { status: 201, description: 'The draft', schema: CampaignView },
    errors: {
      404: '`NOT_FOUND`: no such club',
      422: '`SUBSCRIPTION_REQUIRED`; `CAMPAIGN_INVALID_STATE`: the club is suspended; `INVALID_CAMPAIGN_TARGET`: the session or activity is not the club’s, or not usable',
    },
  })
  create(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @Body({ schema: CreateCampaignRequest }) body: CreateCampaignRequest) {
    return this.campaigns.create(user, clubId, body);
  }

  @Get()
  @Can(CampaignsPolicy, 'clubAccount')
  @ApiParam({ name: 'clubId', description: 'Club id', schema: { type: 'string', format: 'uuid' } })
  @ApiEndpoint({
    tag: 'Campaigns',
    operationId: 'campaigns.listForClub',
    summary: 'Campaign history',
    description: 'Newest first, filterable by status. Still available while the club is suspended or unpaid.',
    auth: 'required',
    access: MANAGERS,
    success: { status: 200, description: 'A page of campaigns', schema: CampaignPage },
  })
  list(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @Query({ schema: CampaignsQuery }) query: CampaignsQuery) {
    return this.campaigns.list(user, clubId, query);
  }
}

@Controller({ path: 'campaigns/:campaignId' })
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get()
  @Can(CampaignsPolicy, 'clubAccount')
  @CAMPAIGN
  @ApiEndpoint({
    tag: 'Campaigns',
    operationId: 'campaigns.get',
    summary: 'View a campaign',
    description: 'With its status, schedule, recipients reached so far, and why it failed, if it did.',
    auth: 'required',
    access: MANAGERS,
    success: { status: 200, description: 'The campaign', schema: CampaignView },
    errors: { 404: NOT_FOUND },
  })
  get(@CurrentUser() user: Principal, @Param('campaignId', { schema: Uuid }) campaignId: string) {
    return this.campaigns.get(user, campaignId);
  }

  @Patch()
  @Can(CampaignsPolicy, 'clubAccount')
  @CAMPAIGN
  @ApiEndpoint({
    tag: 'Campaigns',
    operationId: 'campaigns.update',
    summary: 'Edit a draft',
    description: 'Drafts only (BR-CMP-4). The type and audience rules apply to the result (Q-56).',
    auth: 'required',
    access: MANAGERS,
    success: { status: 200, description: 'The draft', schema: CampaignView },
    errors: { 404: NOT_FOUND, 409: '`CAMPAIGN_INVALID_STATE`: not a draft', 422: '`INVALID_CAMPAIGN_TARGET`' },
  })
  update(@CurrentUser() user: Principal, @Param('campaignId', { schema: Uuid }) campaignId: string, @Body({ schema: UpdateCampaignRequest }) body: UpdateCampaignRequest) {
    return this.campaigns.update(user, campaignId, body);
  }

  @Delete()
  @Can(CampaignsPolicy, 'clubAccount')
  @CAMPAIGN
  @ApiEndpoint({
    tag: 'Campaigns',
    operationId: 'campaigns.deleteDraft',
    summary: 'Delete a draft',
    description: 'Drafts only (BR-CMP-4).',
    auth: 'required',
    access: MANAGERS,
    success: { status: 204, description: 'Deleted' },
    errors: { 404: NOT_FOUND, 409: '`CAMPAIGN_INVALID_STATE`: not a draft' },
  })
  async remove(@CurrentUser() user: Principal, @Param('campaignId', { schema: Uuid }) campaignId: string): Promise<void> {
    await this.campaigns.deleteDraft(user, campaignId);
  }

  @Post('send')
  @Can(CampaignsPolicy, 'clubAccount')
  @Idempotent()
  @CAMPAIGN
  @ApiEndpoint({
    tag: 'Campaigns',
    operationId: 'campaigns.send',
    summary: 'Send or schedule',
    description:
      'Sends now (`sending`, delivered in the background) or at `scheduledAt` (`scheduled`); both answer 202 (BR-CMP-3). Each person is reached once, as a push and in-app notification. At delivery, the club, its subscription and the session are checked again; if one no longer holds, the campaign ends `failed` with the reason (Q-57).',
    auth: 'required',
    access: MANAGERS,
    idempotencyKey: true,
    success: { status: 202, description: 'The campaign, sending or scheduled', schema: CampaignView },
    errors: {
      404: NOT_FOUND,
      409: '`CAMPAIGN_INVALID_STATE`: not a draft',
      422: '`SUBSCRIPTION_REQUIRED`; `CAMPAIGN_INVALID_STATE`: suspended club, or `scheduledAt` not in the future; `INVALID_CAMPAIGN_TARGET`',
    },
  })
  send(@CurrentUser() user: Principal, @Param('campaignId', { schema: Uuid }) campaignId: string, @Body({ schema: SendCampaignRequest }) body: SendCampaignRequest) {
    return this.campaigns.send(user, campaignId, body.scheduledAt);
  }

  @Post('cancel')
  @Can(CampaignsPolicy, 'clubAccount')
  @CAMPAIGN
  @ApiEndpoint({
    tag: 'Campaigns',
    operationId: 'campaigns.cancelScheduled',
    summary: 'Cancel a scheduled campaign',
    description: 'Scheduled only (BR-CMP-4). Cancelled campaigns stay cancelled (Q-57).',
    auth: 'required',
    access: MANAGERS,
    success: { status: 200, description: 'The campaign', schema: CampaignView },
    errors: { 404: NOT_FOUND, 409: '`CAMPAIGN_INVALID_STATE`: not scheduled' },
  })
  cancel(@CurrentUser() user: Principal, @Param('campaignId', { schema: Uuid }) campaignId: string) {
    return this.campaigns.cancel(user, campaignId);
  }
}

@Controller({ path: 'admin/campaigns' })
@Can(AdminPolicy, 'access')
export class AdminCampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get()
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.listCampaigns',
    summary: 'Monitor campaigns',
    description: 'Every club’s campaigns, newest first, filterable by club and status (for example `sending`, to spot stuck deliveries).',
    auth: 'required',
    access: 'Platform admins only (BR-ADM-1).',
    success: { status: 200, description: 'A page of campaigns', schema: CampaignPage },
  })
  list(@Query({ schema: AdminCampaignsQuery }) query: AdminCampaignsQuery) {
    return this.campaigns.listAll(query);
  }
}
