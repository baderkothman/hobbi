import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiParam } from '@nestjs/swagger';
import { ActivityStatsPage, ActivityStatsQuery, AnalyticsQuery, BookingStats, ClubOverview, FollowerStats, ParticipantStats, Uuid } from '@hobbi/validation';
import { RequestId } from '../../common/http/request-id.decorator.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import type { Principal } from '../auth/principal.js';
import { AnalyticsPolicy } from './analytics.policy.js';
import { AnalyticsService } from './analytics.service.js';
import { ExportsService } from './exports.service.js';

const CLUB = ApiParam({ name: 'clubId', description: 'Club id', schema: { type: 'string', format: 'uuid' } });
const ANALYTICS_ACCESS = 'Staff with `analytics.view`; the club needs an active subscription (Q-07).';
const EXPORT_ACCESS = 'Staff with `exports.download`; the club needs an active subscription (Q-07). Phone numbers only for staff who also hold `bookings.manage` (BR-BKG-9).';
const ERRORS = { 404: '`NOT_FOUND`: no such club', 422: '`SUBSCRIPTION_REQUIRED`' };
const RANGE = 'Days are UTC; `from` and `to` are whole days, `to` included, at most 366 days (Q-58).';
const CSV_NOTE =
  'UTF-8 with a byte-order mark, RFC 4180 quoting, CRLF lines. Cells that start with `=`, `+`, `-`, `@`, a tab or a carriage return get a leading `\'` so spreadsheets never run them as formulas (phone numbers included). Audit-logged with the row count.';

@Controller({ path: 'clubs/:clubId/analytics' })
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('overview')
  @Can(AnalyticsPolicy, 'clubAccount')
  @CLUB
  @ApiEndpoint({
    tag: 'Analytics',
    operationId: 'analytics.getClubOverview',
    summary: 'Club overview',
    description: `Bookings by event, sessions and fill rate, attendance, participants, followers, members, reviews and campaigns in the range. Counts only, the same for every staff member. ${RANGE}`,
    auth: 'required',
    access: ANALYTICS_ACCESS,
    success: { status: 200, description: 'The overview', schema: ClubOverview },
    errors: ERRORS,
  })
  overview(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @Query({ schema: AnalyticsQuery }) query: AnalyticsQuery) {
    return this.analytics.overview(user, clubId, query);
  }

  @Get('bookings')
  @Can(AnalyticsPolicy, 'clubAccount')
  @CLUB
  @ApiEndpoint({
    tag: 'Analytics',
    operationId: 'analytics.getBookingStats',
    summary: 'Booking statistics',
    description: `Per day: bookings requested, and those approved, rejected, cancelled (by the explorer, the club or the system) and expired that day. ${RANGE}`,
    auth: 'required',
    access: ANALYTICS_ACCESS,
    success: { status: 200, description: 'One row per day', schema: BookingStats },
    errors: ERRORS,
  })
  bookings(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @Query({ schema: AnalyticsQuery }) query: AnalyticsQuery) {
    return this.analytics.bookingStats(user, clubId, query);
  }

  @Get('activities')
  @Can(AnalyticsPolicy, 'clubAccount')
  @CLUB
  @ApiEndpoint({
    tag: 'Analytics',
    operationId: 'analytics.getActivityStats',
    summary: 'Activity statistics',
    description: `Per activity, newest first: sessions, seats and fill rate in the range, and its reviews. ${RANGE}`,
    auth: 'required',
    access: ANALYTICS_ACCESS,
    success: { status: 200, description: 'A page of activities', schema: ActivityStatsPage },
    errors: ERRORS,
  })
  activities(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @Query({ schema: ActivityStatsQuery }) query: ActivityStatsQuery) {
    return this.analytics.activityStats(user, clubId, query);
  }

  @Get('participants')
  @Can(AnalyticsPolicy, 'clubAccount')
  @CLUB
  @ApiEndpoint({
    tag: 'Analytics',
    operationId: 'analytics.getParticipantStats',
    summary: 'Participant statistics',
    description: `Unique, repeat, new and returning participants, and attendance. Counts only: no names, ages or places (Q-58). ${RANGE}`,
    auth: 'required',
    access: ANALYTICS_ACCESS,
    success: { status: 200, description: 'The counts', schema: ParticipantStats },
    errors: ERRORS,
  })
  participants(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @Query({ schema: AnalyticsQuery }) query: AnalyticsQuery) {
    return this.analytics.participantStats(user, clubId, query);
  }

  @Get('followers')
  @Can(AnalyticsPolicy, 'clubAccount')
  @CLUB
  @ApiEndpoint({
    tag: 'Analytics',
    operationId: 'analytics.getFollowerStats',
    summary: 'Follower statistics',
    description: `Followers now, muted followers, and new follows per day. Unfollows are not recorded, so there is no loss or net figure (Q-58). ${RANGE}`,
    auth: 'required',
    access: ANALYTICS_ACCESS,
    success: { status: 200, description: 'The counts', schema: FollowerStats },
    errors: ERRORS,
  })
  followers(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @Query({ schema: AnalyticsQuery }) query: AnalyticsQuery) {
    return this.analytics.followerStats(user, clubId, query);
  }
}

@Controller({ path: 'clubs/:clubId/exports' })
export class ExportsController {
  constructor(private readonly exports: ExportsService) {}

  @Get('bookings.csv')
  @Can(AnalyticsPolicy, 'clubAccount')
  @CLUB
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="hobbi-bookings.csv"')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    tag: 'Exports',
    operationId: 'exports.exportBookings',
    summary: 'Export bookings',
    description: `Every booking of sessions starting in the range, in any status: booking id, status, session start, activity, explorer name, requested at, and \`phone\` when allowed (approved and within ${'the disclosure window'}, Q-17). Never email addresses. ${RANGE} ${CSV_NOTE}`,
    auth: 'required',
    access: EXPORT_ACCESS,
    success: { status: 200, description: 'The CSV file', text: { contentType: 'text/csv', example: 'booking_id,status,session_starts_at,activity,explorer,requested_at\r\n…' } },
    errors: ERRORS,
  })
  bookings(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Query({ schema: AnalyticsQuery }) query: AnalyticsQuery,
    @RequestId() requestId?: string,
  ): Promise<string> {
    return this.exports.bookings(user, clubId, query, requestId);
  }

  @Get('participants.csv')
  @Can(AnalyticsPolicy, 'clubAccount')
  @CLUB
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="hobbi-participants.csv"')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    tag: 'Exports',
    operationId: 'exports.exportParticipants',
    summary: 'Export participants',
    description: `Approved bookings of sessions (not cancelled) starting in the range: session start, activity, explorer name, attendance, and \`phone\` when allowed (Q-59). ${RANGE} ${CSV_NOTE}`,
    auth: 'required',
    access: EXPORT_ACCESS,
    success: { status: 200, description: 'The CSV file', text: { contentType: 'text/csv', example: 'session_starts_at,activity,explorer,attendance\r\n…' } },
    errors: ERRORS,
  })
  participants(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Query({ schema: AnalyticsQuery }) query: AnalyticsQuery,
    @RequestId() requestId?: string,
  ): Promise<string> {
    return this.exports.participants(user, clubId, query, requestId);
  }

  @Get('followers.csv')
  @Can(AnalyticsPolicy, 'clubAccount')
  @CLUB
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="hobbi-followers.csv"')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    tag: 'Exports',
    operationId: 'exports.exportFollowers',
    summary: 'Export followers',
    description: `Public profile fields only: display name, username, followed at (Q-13). The same people \`social.listClubFollowers\` shows you; people in a block with you are left out (M7). ${CSV_NOTE}`,
    auth: 'required',
    access: 'Staff with `exports.download`; the club needs an active subscription (Q-07).',
    success: { status: 200, description: 'The CSV file', text: { contentType: 'text/csv', example: 'display_name,username,followed_at\r\n…' } },
    errors: ERRORS,
  })
  followers(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @RequestId() requestId?: string): Promise<string> {
    return this.exports.followers(user, clubId, requestId);
  }
}
