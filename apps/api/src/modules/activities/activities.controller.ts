import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiParam } from '@nestjs/swagger';
import {
  ActivityPage,
  ActivitySearchPage,
  ActivitySearchQuery,
  ActivitySessionPage,
  ActivitySessionsQuery,
  ActivitySessionView,
  ActivityView,
  CancelSessionRequest,
  ClubActivitiesQuery,
  ClubSessionPage,
  ClubSessionsQuery,
  ClubSearchPage,
  ClubSearchQuery,
  CreateActivityRequest,
  CreateSeriesRequest,
  CreateSessionRequest,
  RecommendationList,
  RecommendationQuery,
  SeriesList,
  SeriesView,
  UpdateActivityRequest,
  UpdateSeriesRequest,
  UpdateSessionRequest,
  Uuid,
} from '@hobbi/validation';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import type { Principal } from '../auth/principal.js';
import { ActivitiesService } from './activities.service.js';
import { DiscoveryPolicy } from './discovery.policy.js';
import { DiscoveryService } from './discovery.service.js';
import { SeriesService } from './series.service.js';
import { SessionsService } from './sessions.service.js';

const uuidParam = (name: string, description: string) => ApiParam({ name, description, schema: { type: 'string', format: 'uuid' } });
const ACTIVITY = uuidParam('activityId', 'Activity id');
const CLUB = uuidParam('clubId', 'Club id');
const SESSION = uuidParam('sessionId', 'Session id');
const SERIES = uuidParam('seriesId', 'Series id');
const MANAGE = 'Club staff with `activities.manage` (the owner always has it).';
const NOT_MANAGER = {
  403: '`FORBIDDEN`: can see the activity but lacks `activities.manage`',
  404: '`NOT_FOUND`: no such activity, or not visible to the caller (drafts are visible to their club’s managers only)',
};

/** Public discovery and activity management under `/activities`. Static paths come before `:activityId`. */
@Controller({ path: 'activities' })
export class ActivitiesController {
  constructor(
    private readonly activities: ActivitiesService,
    private readonly sessions: SessionsService,
    private readonly series: SeriesService,
    private readonly discovery: DiscoveryService,
  ) {}

  @Get()
  @ApiEndpoint({
    tag: 'Discovery',
    operationId: 'discovery.searchActivities',
    summary: 'Search activities',
    description:
      'Published activities of verified clubs that have an upcoming scheduled session, each with its next matching session. `q` matches words in the title and description by prefix (accents must match). Filters: categories (a parent includes its sub-categories), a point with radius (default 25 km, measured to the session’s venue), a time window, `priceMax` with `currency` (no conversion between currencies), `free`, `hasAvailability` and `clubId`. Sorted by soonest session, or by distance when `lat`/`lng` are given. Prices are informational: payment happens with the club.',
    auth: 'public',
    access: 'Anyone.',
    success: { status: 200, description: 'A page of activities', schema: ActivitySearchPage },
  })
  search(@Query({ schema: ActivitySearchQuery }) query: ActivitySearchQuery) {
    return this.discovery.searchActivities(query);
  }

  @Get('recommended')
  @Can(DiscoveryPolicy, 'recommendations')
  @ApiEndpoint({
    tag: 'Discovery',
    operationId: 'discovery.listRecommendedActivities',
    summary: 'Recommended activities',
    description:
      'Upcoming activities with free seats, ranked by matching the explorer’s interests, then being within 25 km of their profile location, then starting soonest. Without interests or a location, simply the soonest. Not paginated; at most `limit` items.',
    auth: 'required',
    access: 'Explorer accounts only.',
    success: { status: 200, description: 'Recommendations, best first', schema: RecommendationList },
  })
  recommended(@CurrentUser() user: Principal, @Query({ schema: RecommendationQuery }) query: RecommendationQuery) {
    return this.discovery.recommend(user, query.limit);
  }

  @Get(':activityId')
  @Can.Anyone()
  @ACTIVITY
  @ApiEndpoint({
    tag: 'Discovery',
    operationId: 'discovery.getActivity',
    summary: 'Get an activity',
    description:
      'Published activities of active clubs are public. The club’s managers also see drafts and unpublished activities, with `management` details.',
    auth: 'optional',
    access: 'Anyone for published activities; drafts and unpublished ones only for the club’s staff with `activities.manage`.',
    success: { status: 200, description: 'The activity', schema: ActivityView },
    errors: { 404: NOT_MANAGER[404] },
  })
  get(@CurrentUser() user: Principal | null, @Param('activityId', { schema: Uuid }) activityId: string) {
    return this.activities.get(user, activityId);
  }

  @Patch(':activityId')
  @Can.Anyone()
  @ACTIVITY
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.update',
    summary: 'Update an activity',
    description:
      'Partial update; `null` clears an optional field. A published activity must keep its location, price and default capacity (`ACTIVITY_INCOMPLETE`). Changing the default capacity does not change existing sessions.',
    auth: 'required',
    access: MANAGE,
    success: { status: 200, description: 'The updated activity', schema: ActivityView },
    errors: {
      ...NOT_MANAGER,
      409: '`ACTIVITY_INVALID_STATE`: archived, or published/unpublished while this request ran',
      422: '`ACTIVITY_INCOMPLETE`, `UNKNOWN_CATEGORY`, `INVALID_LOCATION`, `INVALID_ACTIVITY_MEDIA`',
    },
  })
  update(
    @CurrentUser() user: Principal,
    @Param('activityId', { schema: Uuid }) activityId: string,
    @Body({ schema: UpdateActivityRequest }) body: UpdateActivityRequest,
  ) {
    return this.activities.update(user, activityId, body);
  }

  @Delete(':activityId')
  @Can.Anyone()
  @ACTIVITY
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.deleteDraft',
    summary: 'Delete a draft activity',
    description: 'Deletes a draft with its sessions and series. Activities that were ever published are unpublished instead, keeping their history.',
    auth: 'required',
    access: MANAGE,
    success: { status: 204, description: 'Deleted' },
    errors: { ...NOT_MANAGER, 409: '`ACTIVITY_NOT_DRAFT`' },
  })
  async deleteDraft(@CurrentUser() user: Principal, @Param('activityId', { schema: Uuid }) activityId: string): Promise<void> {
    await this.activities.deleteDraft(user, activityId);
  }

  @Post(':activityId/publish')
  @Can.Anyone()
  @ACTIVITY
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.publish',
    summary: 'Publish an activity',
    description:
      'Makes a draft or unpublished activity discoverable and bookable (BR-ACT-2). Requires a verified, active club with an active subscription, a location, a price (0 for free), a default capacity and at least one future scheduled session. Activities unpublished by Hobbi stay locked.',
    auth: 'required',
    access: MANAGE,
    success: { status: 200, description: 'The published activity', schema: ActivityView },
    errors: {
      ...NOT_MANAGER,
      409: '`ACTIVITY_INVALID_STATE`: already published, archived, or changed while this request ran',
      422: '`CLUB_NOT_VERIFIED`, `SUBSCRIPTION_REQUIRED`, `ACTIVITY_INCOMPLETE`, `INVALID_LOCATION` (archived since), `UNKNOWN_CATEGORY` (retired since), `NO_UPCOMING_SESSION`, `ACTIVITY_LOCKED_BY_ADMIN`',
    },
  })
  publish(@CurrentUser() user: Principal, @Param('activityId', { schema: Uuid }) activityId: string) {
    return this.activities.publish(user, activityId);
  }

  @Post(':activityId/unpublish')
  @Can.Anyone()
  @ACTIVITY
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.unpublish',
    summary: 'Unpublish an activity',
    description: 'Hides the activity from discovery and new bookings (BR-ACT-3). Existing bookings and sessions are kept; the club can publish again.',
    auth: 'required',
    access: MANAGE,
    success: { status: 200, description: 'The unpublished activity', schema: ActivityView },
    errors: { ...NOT_MANAGER, 409: '`ACTIVITY_INVALID_STATE`: not published' },
  })
  unpublish(@CurrentUser() user: Principal, @Param('activityId', { schema: Uuid }) activityId: string) {
    return this.activities.unpublish(user, activityId);
  }

  @Get(':activityId/sessions')
  @Can.Anyone()
  @ACTIVITY
  @ApiEndpoint({
    tag: 'Discovery',
    operationId: 'discovery.listActivitySessions',
    summary: 'List an activity’s sessions',
    description:
      'The schedule, soonest first, with seats left. The public sees scheduled sessions from now on; the club’s managers may filter by `status` and look back with `from`.',
    auth: 'optional',
    access: 'Anyone who can see the activity.',
    success: { status: 200, description: 'A page of sessions', schema: ActivitySessionPage },
    errors: { 404: NOT_MANAGER[404] },
  })
  listSessions(
    @CurrentUser() user: Principal | null,
    @Param('activityId', { schema: Uuid }) activityId: string,
    @Query({ schema: ActivitySessionsQuery }) query: ActivitySessionsQuery,
  ) {
    return this.sessions.listForActivity(user, activityId, query);
  }

  @Post(':activityId/sessions')
  @Can.Anyone()
  @ACTIVITY
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.createSession',
    summary: 'Add a session',
    description:
      'A single future occurrence. `timezone` is the venue’s IANA zone, for showing local times. Capacity defaults to the activity’s default capacity; the location to the activity’s.',
    auth: 'required',
    access: MANAGE,
    success: { status: 201, description: 'The new session', schema: ActivitySessionView },
    errors: {
      ...NOT_MANAGER,
      409: '`ACTIVITY_INVALID_STATE`: archived',
      422: '`SESSION_IN_PAST`, `INVALID_TIMEZONE`, `INVALID_LOCATION`, `ACTIVITY_INCOMPLETE` (no capacity given or defaulted)',
    },
  })
  createSession(
    @CurrentUser() user: Principal,
    @Param('activityId', { schema: Uuid }) activityId: string,
    @Body({ schema: CreateSessionRequest }) body: CreateSessionRequest,
  ) {
    return this.sessions.create(user, activityId, body);
  }

  @Get(':activityId/series')
  @Can.Anyone()
  @ACTIVITY
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.listSeries',
    summary: 'List an activity’s recurring series',
    description: 'Every series, active and ended, oldest first. Their sessions are listed with the schedule.',
    auth: 'required',
    access: MANAGE,
    success: { status: 200, description: 'The series', schema: SeriesList },
    errors: NOT_MANAGER,
  })
  listSeries(@CurrentUser() user: Principal, @Param('activityId', { schema: Uuid }) activityId: string) {
    return this.series.list(user, activityId);
  }

  @Post(':activityId/series')
  @Can.Anyone()
  @ACTIVITY
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.createSeries',
    summary: 'Create a recurring series',
    description:
      'Daily or weekly (on chosen weekdays), every 1–4 days or weeks, at a local time in the venue’s zone: the wall-clock time stays fixed across daylight-saving changes (a time that does not exist moves forward; a repeated one takes its first occurrence). Sessions are generated 90 days ahead and extended daily (BR-ACT-9).',
    auth: 'required',
    access: MANAGE,
    success: { status: 201, description: 'The new series', schema: SeriesView },
    errors: {
      ...NOT_MANAGER,
      409: '`ACTIVITY_INVALID_STATE`: archived',
      422: '`INVALID_TIMEZONE`, `INVALID_LOCATION`, `ACTIVITY_INCOMPLETE` (no capacity given or defaulted)',
    },
  })
  createSeries(
    @CurrentUser() user: Principal,
    @Param('activityId', { schema: Uuid }) activityId: string,
    @Body({ schema: CreateSeriesRequest }) body: CreateSeriesRequest,
  ) {
    return this.series.create(user, activityId, body);
  }
}

@Controller({ path: 'clubs' })
export class ClubDiscoveryController {
  constructor(
    private readonly activities: ActivitiesService,
    private readonly discovery: DiscoveryService,
    private readonly sessions: SessionsService,
  ) {}

  @Get()
  @ApiEndpoint({
    tag: 'Discovery',
    operationId: 'discovery.searchClubs',
    summary: 'Search clubs',
    description:
      'Active clubs by name. `q` matches words in the name and description by prefix; `categoryId` keeps clubs with published activities in those categories; a point with radius keeps clubs with a location nearby; `verifiedOnly` keeps verified clubs. Images are included once approved.',
    auth: 'public',
    access: 'Anyone.',
    success: { status: 200, description: 'A page of clubs', schema: ClubSearchPage },
  })
  search(@Query({ schema: ClubSearchQuery }) query: ClubSearchQuery) {
    return this.discovery.searchClubs(query);
  }

  @Post(':clubId/activities')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.create',
    summary: 'Create a draft activity',
    description:
      'Starts as a draft (BR-ACT-1): only the title and category are needed now; location, price and default capacity are needed to publish. Any club may draft; publishing needs verification and a subscription.',
    auth: 'required',
    access: MANAGE,
    success: { status: 201, description: 'The new draft', schema: ActivityView },
    errors: {
      403: '`FORBIDDEN`: not this club’s staff, or missing `activities.manage`',
      404: '`NOT_FOUND`: no such club',
      422: '`UNKNOWN_CATEGORY`, `INVALID_LOCATION`, `INVALID_ACTIVITY_MEDIA`',
    },
  })
  create(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Body({ schema: CreateActivityRequest }) body: CreateActivityRequest,
  ) {
    return this.activities.create(user, clubId, body);
  }

  @Get(':clubId/sessions')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.listClubSessions',
    summary: 'List a club’s sessions by date',
    description:
      'Every session of the club’s activities that starts in the range (at most 31 days), soonest first, with live counts of pending and approved bookings, check-ins and the waitlist. For the day-of view and the session calendar.',
    auth: 'required',
    access: 'Club staff with `bookings.manage` or `activities.manage` (the owner always has both).',
    success: { status: 200, description: 'A page of sessions', schema: ClubSessionPage },
    errors: { 403: '`FORBIDDEN`: not this club’s staff, or missing both permissions', 404: '`NOT_FOUND`: no such club' },
  })
  listSessions(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Query({ schema: ClubSessionsQuery }) query: ClubSessionsQuery,
  ) {
    return this.sessions.listForClub(user, clubId, query);
  }

  @Get(':clubId/activities')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.listForClub',
    summary: 'List a club’s activities',
    description: 'Newest first. The public sees published activities; the club’s managers see every status and may filter by `status`.',
    auth: 'optional',
    access: 'Anyone (published only); club staff with `activities.manage` see all.',
    success: { status: 200, description: 'A page of activities', schema: ActivityPage },
    errors: { 404: '`NOT_FOUND`: no such club' },
  })
  list(
    @CurrentUser() user: Principal | null,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Query({ schema: ClubActivitiesQuery }) query: ClubActivitiesQuery,
  ) {
    return this.activities.listForClub(user, clubId, query);
  }
}

@Controller({ path: 'sessions' })
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Patch(':sessionId')
  @Can.Anyone()
  @SESSION
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.updateSession',
    summary: 'Change a session',
    description:
      'Future scheduled sessions only. Capacity cannot drop below seats already reserved. A session from a series is then left alone by later series edits.',
    auth: 'required',
    access: MANAGE,
    success: { status: 200, description: 'The updated session', schema: ActivitySessionView },
    errors: {
      ...NOT_MANAGER,
      404: '`NOT_FOUND`: no such session, or its activity is not visible to the caller',
      409: '`SESSION_INVALID_STATE`, `CAPACITY_BELOW_RESERVED`',
      422: '`SESSION_IN_PAST`, `INVALID_TIMEZONE`, `INVALID_LOCATION`',
    },
  })
  update(
    @CurrentUser() user: Principal,
    @Param('sessionId', { schema: Uuid }) sessionId: string,
    @Body({ schema: UpdateSessionRequest }) body: UpdateSessionRequest,
  ) {
    return this.sessions.update(user, sessionId, body);
  }

  @Post(':sessionId/cancel')
  @Can.Anyone()
  @SESSION
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.cancelSession',
    summary: 'Cancel a session',
    description: 'Cancels a future scheduled session with a reason shown to participants (BR-ACT-7). The session stays listed for managers.',
    auth: 'required',
    access: MANAGE,
    success: { status: 200, description: 'The cancelled session', schema: ActivitySessionView },
    errors: {
      ...NOT_MANAGER,
      404: '`NOT_FOUND`: no such session, or its activity is not visible to the caller',
      409: '`SESSION_INVALID_STATE`',
    },
  })
  cancel(
    @CurrentUser() user: Principal,
    @Param('sessionId', { schema: Uuid }) sessionId: string,
    @Body({ schema: CancelSessionRequest }) body: CancelSessionRequest,
  ) {
    return this.sessions.cancel(user, sessionId, body.reason);
  }
}

@Controller({ path: 'series' })
export class SeriesController {
  constructor(private readonly series: SeriesService) {}

  @Patch(':seriesId')
  @Can.Anyone()
  @SERIES
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.updateSeries',
    summary: 'Change a recurring series',
    description:
      'Applies to future sessions: those not yet booked or edited by hand are regenerated from the new rule; booked or hand-edited sessions keep their time and settings.',
    auth: 'required',
    access: MANAGE,
    success: { status: 200, description: 'The updated series', schema: SeriesView },
    errors: {
      ...NOT_MANAGER,
      404: '`NOT_FOUND`: no such series, or its activity is not visible to the caller',
      409: '`SERIES_INVALID_STATE`: ended',
      422: '`INVALID_LOCATION`, `ACTIVITY_INCOMPLETE`',
    },
  })
  update(
    @CurrentUser() user: Principal,
    @Param('seriesId', { schema: Uuid }) seriesId: string,
    @Body({ schema: UpdateSeriesRequest }) body: UpdateSeriesRequest,
  ) {
    return this.series.update(user, seriesId, body);
  }

  @Post(':seriesId/end')
  @Can.Anyone()
  @SERIES
  @ApiEndpoint({
    tag: 'Activities',
    operationId: 'activities.endSeries',
    summary: 'End a recurring series',
    description: 'Stops generating sessions and cancels future sessions without bookings. Booked sessions stay until the club cancels them.',
    auth: 'required',
    access: MANAGE,
    success: { status: 200, description: 'The ended series', schema: SeriesView },
    errors: {
      ...NOT_MANAGER,
      404: '`NOT_FOUND`: no such series, or its activity is not visible to the caller',
      409: '`SERIES_INVALID_STATE`: already ended',
    },
  })
  end(@CurrentUser() user: Principal, @Param('seriesId', { schema: Uuid }) seriesId: string) {
    return this.series.end(user, seriesId);
  }
}
