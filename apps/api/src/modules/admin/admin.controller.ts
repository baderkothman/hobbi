import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiParam } from '@nestjs/swagger';
import {
  AdminActionRequest,
  AdminActivitiesQuery,
  AdminActivityPage,
  AdminActivitySummary,
  AdminClubPage,
  AdminClubsQuery,
  AdminClubView,
  AdminDashboard,
  AdminReportPage,
  AdminReportsQuery,
  AdminReportView,
  AdminUserPage,
  AdminUsersQuery,
  AdminUserView,
  AuditLogPage,
  AuditLogsQuery,
  DismissReportRequest,
  PlatformStats,
  PlatformStatsQuery,
  RemoveContentRequest,
  Uuid,
} from '@hobbi/validation';
import { RequestId } from '../../common/http/request-id.decorator.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import type { Principal } from '../auth/principal.js';
import { AdminAccountsService } from './admin-accounts.service.js';
import { AdminContentService } from './admin-content.service.js';
import { AdminInsightsService } from './admin-insights.service.js';
import { AdminPolicy } from './admin.policy.js';

const ADMIN = 'Platform admins only (BR-ADM-1).';
const ADMIN_WRITE = 'Platform admins only (BR-ADM-1). Audit-logged in the same transaction (BR-ADM-2).';
const id = (name: string, description: string) => ApiParam({ name, description, schema: { type: 'string', format: 'uuid' } });
const USER = id('userId', 'User id');
const CLUB = id('clubId', 'Club id');
const ACTIVITY = id('activityId', 'Activity id');
const REPORT = id('reportId', 'Report id');

@Controller({ path: 'admin' })
@Can(AdminPolicy, 'access')
export class AdminOverviewController {
  constructor(private readonly insights: AdminInsightsService) {}

  @Get('dashboard')
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.getDashboard',
    summary: 'Platform dashboard',
    description:
      'The work queues (reports, media moderation, club verification) and headline counts. Admin accounts are not counted as users. Reviews and campaigns join with their milestones.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The dashboard', schema: AdminDashboard },
  })
  dashboard() {
    return this.insights.dashboard();
  }

  @Get('stats')
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.getPlatformStats',
    summary: 'Platform statistics',
    description: 'Daily counts in UTC from `from` to `to` (inclusive, at most 366 days): sign-ups, new clubs, bookings requested and approved, messages and reports.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'One row per day', schema: PlatformStats },
  })
  stats(@Query({ schema: PlatformStatsQuery }) query: PlatformStatsQuery) {
    return this.insights.stats(query);
  }

  @Get('audit-logs')
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.listAuditLogs',
    summary: 'Audit log',
    description: 'Newest first, filtered by actor, target, exact action and a time range (`from` inclusive, `to` exclusive). Entries hold ids and reasons only.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'A page of entries', schema: AuditLogPage },
  })
  auditLogs(@Query({ schema: AuditLogsQuery }) query: AuditLogsQuery) {
    return this.insights.auditLogs(query);
  }
}

@Controller({ path: 'admin/users' })
@Can(AdminPolicy, 'access')
export class AdminUsersController {
  constructor(private readonly accounts: AdminAccountsService) {}

  @Get()
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.listUsers',
    summary: 'List users',
    description: 'Newest first, filtered by account type, status, or part of the email or display name.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'A page of users', schema: AdminUserPage },
  })
  list(@Query({ schema: AdminUsersQuery }) query: AdminUsersQuery) {
    return this.accounts.listUsers(query);
  }

  @Get(':userId')
  @USER
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.getUser',
    summary: 'View a user',
    description: 'The full record, contact details included, with the clubs the user staffs. Each view is audit-logged.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The user', schema: AdminUserView },
    errors: { 404: '`NOT_FOUND`' },
  })
  get(@CurrentUser() admin: Principal, @Param('userId', { schema: Uuid }) userId: string, @RequestId() requestId?: string) {
    return this.accounts.getUser(admin, userId, requestId);
  }

  @Post(':userId/suspend')
  @USER
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.suspendUser',
    summary: 'Suspend a user',
    description:
      'BR-ACC-7: the account cannot sign in; its sessions and tokens end and its live connections close (`session.revoked`, reason `suspended`). Its profile, avatar and media are hidden and its conversations become read-only. Bookings are kept (Q-39). The person is told by email with the reason (Q-37). An account awaiting deletion can be suspended; its deletion waits until it is restored.',
    auth: 'required',
    access: ADMIN_WRITE,
    success: { status: 200, description: 'The user', schema: AdminUserView },
    errors: { 403: '`CANNOT_SUSPEND_ADMIN` (BR-ADM-5)', 404: '`NOT_FOUND`: no such user, or deleted', 409: '`USER_INVALID_STATE`: already suspended' },
  })
  suspend(
    @CurrentUser() admin: Principal,
    @Param('userId', { schema: Uuid }) userId: string,
    @Body({ schema: AdminActionRequest }) body: AdminActionRequest,
    @RequestId() requestId?: string,
  ) {
    return this.accounts.suspendUser(admin, userId, body.reason, requestId);
  }

  @Post(':userId/restore')
  @USER
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.restoreUser',
    summary: 'Restore a user',
    description: 'Ends a suspension: back to `active`, or to `pending_deletion` if the person had asked for deletion before. The person is told by email.',
    auth: 'required',
    access: ADMIN_WRITE,
    success: { status: 200, description: 'The user', schema: AdminUserView },
    errors: { 404: '`NOT_FOUND`', 409: '`USER_INVALID_STATE`: not suspended' },
  })
  restore(
    @CurrentUser() admin: Principal,
    @Param('userId', { schema: Uuid }) userId: string,
    @Body({ schema: AdminActionRequest }) body: AdminActionRequest,
    @RequestId() requestId?: string,
  ) {
    return this.accounts.restoreUser(admin, userId, body.reason, requestId);
  }
}

@Controller({ path: 'admin/clubs' })
@Can(AdminPolicy, 'access')
export class AdminClubsController {
  constructor(private readonly accounts: AdminAccountsService) {}

  @Get()
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.listClubs',
    summary: 'List clubs',
    description: 'Newest first, filtered by status, verification status, or part of the name or slug.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'A page of clubs', schema: AdminClubPage },
  })
  list(@Query({ schema: AdminClubsQuery }) query: AdminClubsQuery) {
    return this.accounts.listClubs(query);
  }

  @Get(':clubId')
  @CLUB
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.getClub',
    summary: 'View a club',
    description: 'The club with its owner, team size, activity and session counts, and open reports about it.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The club', schema: AdminClubView },
    errors: { 404: '`NOT_FOUND`' },
  })
  get(@Param('clubId', { schema: Uuid }) clubId: string) {
    return this.accounts.getClub(clubId);
  }

  @Post(':clubId/suspend')
  @CLUB
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.suspendClub',
    summary: 'Suspend a club',
    description:
      'BR-CLB-9: hidden from everyone but its staff, out of discovery, not bookable; its staff cannot publish, broadcast or start conversations, and its logo and cover are hidden. Existing bookings remain. Every staff member is notified with the reason (Q-37).',
    auth: 'required',
    access: ADMIN_WRITE,
    success: { status: 200, description: 'The club', schema: AdminClubView },
    errors: { 404: '`NOT_FOUND`', 409: '`CLUB_INVALID_STATE`: already suspended' },
  })
  suspend(
    @CurrentUser() admin: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Body({ schema: AdminActionRequest }) body: AdminActionRequest,
    @RequestId() requestId?: string,
  ) {
    return this.accounts.suspendClub(admin, clubId, body.reason, requestId);
  }

  @Post(':clubId/restore')
  @CLUB
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.restoreClub',
    summary: 'Restore a club',
    description: 'Ends a suspension; the staff are notified. Activities unpublished by Hobbi stay unpublished.',
    auth: 'required',
    access: ADMIN_WRITE,
    success: { status: 200, description: 'The club', schema: AdminClubView },
    errors: { 404: '`NOT_FOUND`', 409: '`CLUB_INVALID_STATE`: not suspended' },
  })
  restore(
    @CurrentUser() admin: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Body({ schema: AdminActionRequest }) body: AdminActionRequest,
    @RequestId() requestId?: string,
  ) {
    return this.accounts.restoreClub(admin, clubId, body.reason, requestId);
  }
}

@Controller({ path: 'admin/activities' })
@Can(AdminPolicy, 'access')
export class AdminActivitiesController {
  constructor(private readonly content: AdminContentService) {}

  @Get()
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.listActivities',
    summary: 'List activities',
    description: 'Every activity in any status, newest first, filtered by status, club, `unpublishedByAdmin` or part of the title.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'A page of activities', schema: AdminActivityPage },
  })
  list(@Query({ schema: AdminActivitiesQuery }) query: AdminActivitiesQuery) {
    return this.content.listActivities(query);
  }

  @Post(':activityId/unpublish')
  @ACTIVITY
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.unpublishActivity',
    summary: 'Unpublish an activity',
    description:
      'BR-ACT-3: out of discovery and new bookings, and locked (`unpublishedByAdmin`): the club cannot publish it again. Existing bookings are kept. Staff with `activities.manage` are notified with the reason (Q-37).',
    auth: 'required',
    access: ADMIN_WRITE,
    success: { status: 200, description: 'The activity', schema: AdminActivitySummary },
    errors: { 404: '`NOT_FOUND`', 409: '`ACTIVITY_INVALID_STATE`: not published' },
  })
  unpublish(
    @CurrentUser() admin: Principal,
    @Param('activityId', { schema: Uuid }) activityId: string,
    @Body({ schema: AdminActionRequest }) body: AdminActionRequest,
    @RequestId() requestId?: string,
  ) {
    return this.content.unpublishActivity(admin, activityId, body.reason, requestId);
  }
}

@Controller({ path: 'admin/reports' })
@Can(AdminPolicy, 'access')
export class AdminReportsController {
  constructor(private readonly content: AdminContentService) {}

  @Get()
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.listReports',
    summary: 'List reports',
    description: 'The admins’ queue by default: every `escalated` report, plus `open` reports that no club community handles (Q-40). Oldest first; filter by status or target type.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'A page of reports', schema: AdminReportPage },
  })
  list(@Query({ schema: AdminReportsQuery }) query: AdminReportsQuery) {
    return this.content.listReports(query);
  }

  @Get(':reportId')
  @REPORT
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.getReport',
    summary: 'View a report',
    description:
      'The report, its target as it is now, and how many other open reports concern the same target. For a message, only that message is shown, never its conversation, and the view is audit-logged.',
    auth: 'required',
    access: ADMIN,
    success: { status: 200, description: 'The report', schema: AdminReportView },
    errors: { 404: '`NOT_FOUND`' },
  })
  get(@CurrentUser() admin: Principal, @Param('reportId', { schema: Uuid }) reportId: string, @RequestId() requestId?: string) {
    return this.content.getReport(admin, reportId, requestId);
  }

  @Post(':reportId/dismiss')
  @REPORT
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.dismissReport',
    summary: 'Dismiss a report',
    description: 'Closes this report without action. Its reporter can report the same target again.',
    auth: 'required',
    access: ADMIN_WRITE,
    success: { status: 200, description: 'The report', schema: AdminReportView },
    errors: { 404: '`NOT_FOUND`', 409: '`REPORT_NOT_OPEN`: already handled' },
  })
  dismiss(
    @CurrentUser() admin: Principal,
    @Param('reportId', { schema: Uuid }) reportId: string,
    @Body({ schema: DismissReportRequest }) body: DismissReportRequest,
    @RequestId() requestId?: string,
  ) {
    return this.content.dismissReport(admin, reportId, body.note, requestId);
  }

  @Post(':reportId/remove-content')
  @REPORT
  @ApiEndpoint({
    tag: 'Administration',
    operationId: 'admin.removeReportedContent',
    summary: 'Remove the reported content',
    description:
      'Acts on the target: a message is removed for its participants (kept for review, Q-38), media is deleted, an activity is unpublished and locked, a user or club is suspended. `suspendAuthor` also suspends whoever is responsible (the person, or the club for club content). Every open report about the target becomes `actioned`, and the responsible party is notified with the reason, never the reporter (BR-SAF-4).',
    auth: 'required',
    access: ADMIN_WRITE,
    success: { status: 200, description: 'The report', schema: AdminReportView },
    errors: { 403: '`CANNOT_SUSPEND_ADMIN`', 404: '`NOT_FOUND`', 409: '`REPORT_NOT_OPEN`; `USER_INVALID_STATE` or `CLUB_INVALID_STATE`: already suspended' },
  })
  removeContent(
    @CurrentUser() admin: Principal,
    @Param('reportId', { schema: Uuid }) reportId: string,
    @Body({ schema: RemoveContentRequest }) body: RemoveContentRequest,
    @RequestId() requestId?: string,
  ) {
    return this.content.removeContent(admin, reportId, body, requestId);
  }
}
