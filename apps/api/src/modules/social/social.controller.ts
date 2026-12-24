import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiParam } from '@nestjs/swagger';
import {
  BlockedPage,
  ClubFollowView,
  CreateReportRequest,
  FollowingPage,
  FollowingQuery,
  PageQuery,
  PeopleSearchQuery,
  PersonPage,
  PersonView,
  ReportReceipt,
  UpdateClubFollowRequest,
  Uuid,
} from '@hobbi/validation';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { ReportRequest } from '../../common/throttling/throttling.module.js';
import type { Principal } from '../auth/principal.js';
import { BlocksService } from './blocks.service.js';
import { ReportsService } from './reports.service.js';
import { SocialPolicy } from './social.policy.js';
import { SocialService } from './social.service.js';

const uuidParam = (name: string, description: string) => ApiParam({ name, description, schema: { type: 'string', format: 'uuid' } });
const USER = uuidParam('userId', 'User id');
const CLUB = uuidParam('clubId', 'Club id');
const HIDDEN = '`NOT_FOUND`: no such explorer, or one of you blocked the other (BR-SAF-1)';
const EXPLORERS = 'Explorer accounts only (BR-SOC-1, BR-CLB-8).';

@Controller({ path: 'users' })
export class PeopleController {
  constructor(
    private readonly social: SocialService,
    private readonly blocks: BlocksService,
  ) {}

  @Get()
  @Can.Anyone()
  @ApiEndpoint({
    tag: 'Social',
    operationId: 'social.searchPeople',
    summary: 'Search people',
    description:
      'Explorers whose display name or username contains words starting with `q`. Email, phone and city are never searched. Suspended and deleted accounts, and anyone in a block with the caller, are left out.',
    auth: 'required',
    access: 'Any signed-in account; results contain explorers only.',
    success: { status: 200, description: 'A page of people', schema: PersonPage },
  })
  search(@CurrentUser() user: Principal, @Query({ schema: PeopleSearchQuery }) query: PeopleSearchQuery) {
    return this.social.search(user, query);
  }

  @Get(':userId')
  @Can.Anyone()
  @USER
  @ApiEndpoint({
    tag: 'Social',
    operationId: 'social.getPerson',
    summary: 'View a person',
    description:
      'The public profile (Q-13): display name, username, bio, approved avatar, follower and following counts (counting only people the caller can see), and the relationship to the caller.',
    auth: 'required',
    access: 'Any signed-in account.',
    success: { status: 200, description: 'The person', schema: PersonView },
    errors: { 404: HIDDEN },
  })
  get(@CurrentUser() user: Principal, @Param('userId', { schema: Uuid }) userId: string) {
    return this.social.get(user, userId);
  }

  @Put(':userId/follow')
  @Can(SocialPolicy, 'explorer')
  @USER
  @ApiEndpoint({
    tag: 'Social',
    operationId: 'social.followPerson',
    summary: 'Follow a person',
    description: 'Idempotent. Following needs no approval (Q-13).',
    auth: 'required',
    access: EXPLORERS,
    success: { status: 204, description: 'Following' },
    errors: { 404: HIDDEN, 422: '`CANNOT_FOLLOW_SELF`' },
  })
  async follow(@CurrentUser() user: Principal, @Param('userId', { schema: Uuid }) userId: string): Promise<void> {
    await this.social.follow(user, userId);
  }

  @Delete(':userId/follow')
  @Can(SocialPolicy, 'explorer')
  @USER
  @ApiEndpoint({
    tag: 'Social',
    operationId: 'social.unfollowPerson',
    summary: 'Unfollow a person',
    description: 'Idempotent.',
    auth: 'required',
    access: EXPLORERS,
    success: { status: 204, description: 'Not following' },
  })
  async unfollow(@CurrentUser() user: Principal, @Param('userId', { schema: Uuid }) userId: string): Promise<void> {
    await this.social.unfollow(user, userId);
  }

  @Get(':userId/followers')
  @Can.Anyone()
  @USER
  @ApiEndpoint({
    tag: 'Social',
    operationId: 'social.listFollowers',
    summary: 'List followers',
    description: 'Newest first. People in a block with the caller are left out.',
    auth: 'required',
    access: 'Any signed-in account.',
    success: { status: 200, description: 'A page of people', schema: PersonPage },
    errors: { 404: HIDDEN },
  })
  followers(@CurrentUser() user: Principal, @Param('userId', { schema: Uuid }) userId: string, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.social.followers(user, userId, query);
  }

  @Get(':userId/following')
  @Can.Anyone()
  @USER
  @ApiEndpoint({
    tag: 'Social',
    operationId: 'social.listFollowing',
    summary: 'List who someone follows',
    description:
      'People (`type=person`, the default) or clubs (`type=club`), newest first. Each item has `person` or `club` set, matching `type`. Whether a club is muted is shown only on your own list.',
    auth: 'required',
    access: 'Any signed-in account.',
    success: { status: 200, description: 'A page of followed people or clubs', schema: FollowingPage },
    errors: { 404: HIDDEN },
  })
  following(@CurrentUser() user: Principal, @Param('userId', { schema: Uuid }) userId: string, @Query({ schema: FollowingQuery }) query: FollowingQuery) {
    return this.social.following(user, userId, query);
  }

  @Get(':userId/mutual-connections')
  @Can(SocialPolicy, 'explorer')
  @USER
  @ApiEndpoint({
    tag: 'Social',
    operationId: 'social.listMutualConnections',
    summary: 'List mutual connections',
    description: 'People whom both the caller and this person follow (BR-SOC-3).',
    auth: 'required',
    access: EXPLORERS,
    success: { status: 200, description: 'A page of people', schema: PersonPage },
    errors: { 404: HIDDEN },
  })
  mutual(@CurrentUser() user: Principal, @Param('userId', { schema: Uuid }) userId: string, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.social.mutual(user, userId, query);
  }

  @Put(':userId/block')
  @Can.Anyone()
  @USER
  @ApiEndpoint({
    tag: 'Safety & Reports',
    operationId: 'safety.blockPerson',
    summary: 'Block a person',
    description:
      'Idempotent. Ends follows in both directions; each of you then looks absent to the other (profiles, lists, search, avatars). Unblocking does not restore follows. Bookings with clubs are not affected (BR-BKG-5). Clubs cannot be blocked: unfollow, mute or report them instead (Q-13).',
    auth: 'required',
    access: 'Any signed-in account; any explorer or club account can be blocked.',
    success: { status: 204, description: 'Blocked' },
    errors: { 404: '`NOT_FOUND`: no such user', 422: '`CANNOT_BLOCK_SELF`' },
  })
  async block(@CurrentUser() user: Principal, @Param('userId', { schema: Uuid }) userId: string): Promise<void> {
    await this.blocks.block(user, userId);
  }

  @Delete(':userId/block')
  @Can.Anyone()
  @USER
  @ApiEndpoint({
    tag: 'Safety & Reports',
    operationId: 'safety.unblockPerson',
    summary: 'Unblock a person',
    description: 'Idempotent. Follows ended by the block are not restored.',
    auth: 'required',
    access: 'Any signed-in account.',
    success: { status: 204, description: 'Not blocked' },
  })
  async unblock(@CurrentUser() user: Principal, @Param('userId', { schema: Uuid }) userId: string): Promise<void> {
    await this.blocks.unblock(user, userId);
  }
}

@Controller({ path: 'clubs/:clubId' })
export class ClubSocialController {
  constructor(private readonly social: SocialService) {}

  @Put('follow')
  @Can(SocialPolicy, 'explorer')
  @CLUB
  @ApiEndpoint({
    tag: 'Social',
    operationId: 'social.followClub',
    summary: 'Follow a club',
    description: 'Idempotent; keeps an existing mute setting.',
    auth: 'required',
    access: EXPLORERS,
    success: { status: 200, description: 'The follow', schema: ClubFollowView },
    errors: { 404: '`NOT_FOUND`: no such club, or suspended' },
  })
  follow(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string) {
    return this.social.followClub(user, clubId);
  }

  @Patch('follow')
  @Can(SocialPolicy, 'explorer')
  @CLUB
  @ApiEndpoint({
    tag: 'Social',
    operationId: 'social.updateClubFollow',
    summary: 'Mute or unmute a followed club',
    description:
      'Muting keeps the follow but silences the club’s promotional campaigns and its posts in the feed (BR-SOC-2; campaigns and the feed arrive in M11 and M9). Muted clubs also stop counting as followed in recommendations.',
    auth: 'required',
    access: EXPLORERS,
    success: { status: 200, description: 'The follow', schema: ClubFollowView },
    errors: { 404: '`NOT_FOUND`: no such club, or suspended', 409: '`NOT_FOLLOWING`' },
  })
  update(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Body({ schema: UpdateClubFollowRequest }) body: UpdateClubFollowRequest,
  ) {
    return this.social.updateClubFollow(user, clubId, body.muted);
  }

  @Delete('follow')
  @Can(SocialPolicy, 'explorer')
  @CLUB
  @ApiEndpoint({
    tag: 'Social',
    operationId: 'social.unfollowClub',
    summary: 'Unfollow a club',
    description: 'Idempotent.',
    auth: 'required',
    access: EXPLORERS,
    success: { status: 204, description: 'Not following' },
  })
  async unfollow(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string): Promise<void> {
    await this.social.unfollowClub(user, clubId);
  }

  @Get('followers')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Social',
    operationId: 'social.listClubFollowers',
    summary: 'List a club’s followers',
    description: 'Newest first, with public profile fields only. People in a block with the caller are left out.',
    auth: 'required',
    access: 'Club staff with `analytics.view` (the owner always has it).',
    success: { status: 200, description: 'A page of people', schema: PersonPage },
    errors: { 403: '`FORBIDDEN`: not this club’s staff, or missing `analytics.view`', 404: '`NOT_FOUND`: no such club' },
  })
  followers(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.social.clubFollowers(user, clubId, query);
  }
}

@Controller({ path: 'me' })
export class MySocialController {
  constructor(
    private readonly social: SocialService,
    private readonly blocks: BlocksService,
  ) {}

  @Get('friends')
  @Can(SocialPolicy, 'explorer')
  @ApiEndpoint({
    tag: 'Social',
    operationId: 'social.listFriends',
    summary: 'List my friends',
    description: 'People who follow you back (Q-13), most recent friendship first.',
    auth: 'required',
    access: EXPLORERS,
    success: { status: 200, description: 'A page of people', schema: PersonPage },
  })
  friends(@CurrentUser() user: Principal, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.social.friends(user, query);
  }

  @Get('blocks')
  @Can.Anyone()
  @ApiEndpoint({
    tag: 'Safety & Reports',
    operationId: 'safety.listBlocks',
    summary: 'List people I blocked',
    description: 'Newest first.',
    auth: 'required',
    access: 'Any signed-in account; its own blocks.',
    success: { status: 200, description: 'A page of blocked people', schema: BlockedPage },
  })
  blocked(@CurrentUser() user: Principal, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.blocks.list(user, query);
  }
}

@Controller({ path: 'reports' })
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post()
  @Can.Anyone()
  @ReportRequest()
  @ApiEndpoint({
    tag: 'Safety & Reports',
    operationId: 'safety.createReport',
    summary: 'Report a person or content',
    description:
      'Reports a user, club, activity, media item or message with a reason (Q-33); posts, comments, stories and reviews become reportable with their milestones. You can report someone you blocked, and a message from them: its thread stays readable. A message is reportable by the other side of its conversation, never by its own side (`CANNOT_REPORT_SELF`). Reporters are never revealed to the club or the reported person (BR-SAF-4). Reports outside a club community go straight to the Hobbi team. One open report per target; limited per account per hour.',
    auth: 'required',
    access: 'Any signed-in account; the target must exist and be one you could see.',
    success: { status: 201, description: 'The report receipt', schema: ReportReceipt },
    errors: { 404: '`NOT_FOUND`: nothing to report here', 409: '`ALREADY_REPORTED`', 422: '`CANNOT_REPORT_SELF`' },
  })
  create(@CurrentUser() user: Principal, @Body({ schema: CreateReportRequest }) body: CreateReportRequest) {
    return this.reports.create(user, body);
  }
}
