import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiParam } from '@nestjs/swagger';
import {
  ClubReportPage,
  ClubReportsQuery,
  ClubReportView,
  CommentPage,
  CommentView,
  CreateCommentRequest,
  CreatePostRequest,
  CreateStoryRequest,
  EscalateReportRequest,
  MembershipPage,
  MembershipView,
  PageQuery,
  PostPage,
  PostView,
  ResolveClubReportRequest,
  StoryPage,
  StoryView,
  UpdatePostRequest,
  Uuid,
} from '@hobbi/validation';
import { RequestId } from '../../common/http/request-id.decorator.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import type { Principal } from '../auth/principal.js';
import { ClubReportsService } from './club-reports.service.js';
import { CommunityPolicy } from './community.policy.js';
import { MembershipsService } from './memberships.service.js';
import { PostsService } from './posts.service.js';
import { StoriesService } from './stories.service.js';

const id = (name: string, description: string) => ApiParam({ name, description, schema: { type: 'string', format: 'uuid' } });
const POST_ID = id('postId', 'Post id');
const CLUB = id('clubId', 'Club id');
const USER = id('userId', 'User id');
const NO_POST = '`NOT_FOUND`: no such post, or you cannot see it';
const VISIBILITY =
  'Visibility rules: `public`; `followers` of the author (or of the club, for posts made as a club); `members` of the community. Hidden posts show only to their author and the community’s moderators; a block either way hides a person’s posts (BR-SAF-1).';
const MODERATORS = 'Staff of the post’s community with `community.moderate` (BR-COM-4).';

@Controller({ path: 'feed' })
export class FeedController {
  constructor(private readonly posts: PostsService) {}

  @Get()
  @Can(CommunityPolicy, 'member')
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.getFeed',
    summary: 'Your feed',
    description: `Newest first: people you follow, clubs you follow and have not muted (BR-SOC-2), and the communities you belong to. Club accounts see the communities of their clubs. ${VISIBILITY}`,
    auth: 'required',
    access: 'Explorers and club accounts.',
    success: { status: 200, description: 'A page of posts', schema: PostPage },
  })
  feed(@CurrentUser() user: Principal, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.posts.feed(user, query);
  }
}

@Controller({ path: 'posts' })
export class PostsController {
  constructor(private readonly posts: PostsService) {}

  @Post()
  @Can(CommunityPolicy, 'member')
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.createPost',
    summary: 'Create a post',
    description:
      'Text up to 5000 characters and up to 10 of your own `post` uploads (Q-42). Media shows once approved; until then the post shows without it (BR-COM-3). Post inside a community as an active member or staff; post as a club with `actingClubId` (staff with `community.moderate`), which places it in that club’s community (BR-COM-1).',
    auth: 'required',
    access: 'Explorers as themselves; club accounts as a club (`community.moderate`).',
    success: { status: 201, description: 'The post', schema: PostView },
    errors: {
      403: '`NOT_A_MEMBER`; `POST_NOT_ALLOWED`: a club account without `actingClubId`',
      404: '`NOT_FOUND`: no such club',
      422: '`INVALID_POST_MEDIA`: media not yours, not a `post` upload, rejected, or already used',
    },
  })
  create(@CurrentUser() user: Principal, @Body({ schema: CreatePostRequest }) body: CreatePostRequest) {
    return this.posts.create(user, body);
  }

  @Get(':postId')
  @Can.Anyone()
  @POST_ID
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.getPost',
    summary: 'View a post',
    description: `${VISIBILITY} Anonymous callers see public posts only.`,
    auth: 'optional',
    access: 'Anyone who can see the post.',
    success: { status: 200, description: 'The post', schema: PostView },
    errors: { 404: NO_POST },
  })
  get(@CurrentUser() user: Principal | null, @Param('postId', { schema: Uuid }) postId: string) {
    return this.posts.view(user, postId);
  }

  @Patch(':postId')
  @Can(CommunityPolicy, 'member')
  @POST_ID
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.updatePost',
    summary: 'Edit a post',
    description: 'The text and visibility; media and community stay as they are. `members` needs a community.',
    auth: 'required',
    access: 'The author only.',
    success: { status: 200, description: 'The post', schema: PostView },
    errors: { 404: NO_POST, 422: '`POST_NOT_ALLOWED`' },
  })
  update(@CurrentUser() user: Principal, @Param('postId', { schema: Uuid }) postId: string, @Body({ schema: UpdatePostRequest }) body: UpdatePostRequest) {
    return this.posts.update(user, postId, body);
  }

  @Delete(':postId')
  @Can(CommunityPolicy, 'member')
  @POST_ID
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.deletePost',
    summary: 'Delete a post',
    description: 'Deletes the post with its likes, comments and media.',
    auth: 'required',
    access: `The author, or ${MODERATORS}`,
    success: { status: 204, description: 'Deleted' },
    errors: { 404: NO_POST },
  })
  async remove(@CurrentUser() user: Principal, @Param('postId', { schema: Uuid }) postId: string): Promise<void> {
    await this.posts.remove(user, postId);
  }

  @Put(':postId/like')
  @Can(CommunityPolicy, 'explorer')
  @POST_ID
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.likePost',
    summary: 'Like a post',
    description: 'Idempotent (BR-COM-7). The post must be visible to you. No notification is sent.',
    auth: 'required',
    access: 'Explorer accounts.',
    success: { status: 204, description: 'Liked' },
    errors: { 404: NO_POST },
  })
  async like(@CurrentUser() user: Principal, @Param('postId', { schema: Uuid }) postId: string): Promise<void> {
    await this.posts.like(user, postId);
  }

  @Delete(':postId/like')
  @Can(CommunityPolicy, 'explorer')
  @POST_ID
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.unlikePost',
    summary: 'Unlike a post',
    description: 'Idempotent.',
    auth: 'required',
    access: 'Explorer accounts.',
    success: { status: 204, description: 'Not liked' },
  })
  async unlike(@CurrentUser() user: Principal, @Param('postId', { schema: Uuid }) postId: string): Promise<void> {
    await this.posts.unlike(user, postId);
  }

  @Get(':postId/comments')
  @Can.Anyone()
  @POST_ID
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.listComments',
    summary: 'List comments',
    description: 'Oldest first. Inherits the post’s visibility; comments by people you cannot see (a block either way, a suspended account) are left out.',
    auth: 'optional',
    access: 'Anyone who can see the post.',
    success: { status: 200, description: 'A page of comments', schema: CommentPage },
    errors: { 404: NO_POST },
  })
  comments(@CurrentUser() user: Principal | null, @Param('postId', { schema: Uuid }) postId: string, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.posts.comments(user, postId, query);
  }

  @Post(':postId/comments')
  @Can(CommunityPolicy, 'member')
  @POST_ID
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.createComment',
    summary: 'Comment on a post',
    description: 'Up to 2000 characters (Q-42). The post must be visible to you, so a block with its author refuses it. Club accounts comment as a club (`actingClubId`). No notification is sent.',
    auth: 'required',
    access: 'Explorers as themselves; club accounts as a club (`community.moderate`).',
    success: { status: 201, description: 'The comment', schema: CommentView },
    errors: { 403: '`POST_NOT_ALLOWED`', 404: NO_POST },
  })
  comment(
    @CurrentUser() user: Principal,
    @Param('postId', { schema: Uuid }) postId: string,
    @Body({ schema: CreateCommentRequest }) body: CreateCommentRequest,
  ) {
    return this.posts.comment(user, postId, body);
  }

  @Post(':postId/pin')
  @Can(CommunityPolicy, 'member')
  @POST_ID
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.pinPost',
    summary: 'Pin a post',
    description: 'Shows the post first in its community; at most 3 per community (Q-42). Idempotent.',
    auth: 'required',
    access: MODERATORS,
    success: { status: 200, description: 'The post', schema: PostView },
    errors: { 404: NO_POST, 409: '`PIN_LIMIT_REACHED`; `POST_NOT_ALLOWED`: hidden posts cannot be pinned' },
  })
  pin(@CurrentUser() user: Principal, @Param('postId', { schema: Uuid }) postId: string) {
    return this.posts.setPinned(user, postId, true);
  }

  @Post(':postId/unpin')
  @Can(CommunityPolicy, 'member')
  @POST_ID
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.unpinPost',
    summary: 'Unpin a post',
    description: 'Idempotent.',
    auth: 'required',
    access: MODERATORS,
    success: { status: 200, description: 'The post', schema: PostView },
    errors: { 404: NO_POST },
  })
  unpin(@CurrentUser() user: Principal, @Param('postId', { schema: Uuid }) postId: string) {
    return this.posts.setPinned(user, postId, false);
  }

  @Post(':postId/hide')
  @Can(CommunityPolicy, 'member')
  @POST_ID
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.hidePost',
    summary: 'Hide a post',
    description: 'Hidden from everyone but its author and the community’s moderators (Q-44); unpinned. Audit-logged. Idempotent.',
    auth: 'required',
    access: MODERATORS,
    success: { status: 200, description: 'The post', schema: PostView },
    errors: { 404: NO_POST },
  })
  hide(@CurrentUser() user: Principal, @Param('postId', { schema: Uuid }) postId: string, @RequestId() requestId?: string) {
    return this.posts.setHidden(user, postId, true, requestId);
  }

  @Post(':postId/unhide')
  @Can(CommunityPolicy, 'member')
  @POST_ID
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.unhidePost',
    summary: 'Unhide a post',
    description: 'Audit-logged. Idempotent.',
    auth: 'required',
    access: MODERATORS,
    success: { status: 200, description: 'The post', schema: PostView },
    errors: { 404: NO_POST },
  })
  unhide(@CurrentUser() user: Principal, @Param('postId', { schema: Uuid }) postId: string, @RequestId() requestId?: string) {
    return this.posts.setHidden(user, postId, false, requestId);
  }
}

@Controller({ path: 'comments' })
export class CommentsController {
  constructor(private readonly posts: PostsService) {}

  @Delete(':commentId')
  @Can(CommunityPolicy, 'member')
  @ApiParam({ name: 'commentId', description: 'Comment id', schema: { type: 'string', format: 'uuid' } })
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.deleteComment',
    summary: 'Delete a comment',
    description: 'BR-COM-7.',
    auth: 'required',
    access: `The comment’s author, the post’s author, or ${MODERATORS}`,
    success: { status: 204, description: 'Deleted' },
    errors: { 404: '`NOT_FOUND`: no such comment, or you cannot see it' },
  })
  async remove(@CurrentUser() user: Principal, @Param('commentId', { schema: Uuid }) commentId: string): Promise<void> {
    await this.posts.deleteComment(user, commentId);
  }
}

@Controller({ path: 'users/:userId/posts' })
export class PersonPostsController {
  constructor(private readonly posts: PostsService) {}

  @Get()
  @Can(CommunityPolicy, 'member')
  @USER
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.listPersonPosts',
    summary: 'A person’s posts',
    description: `Their own posts (not those made as a club), newest first. ${VISIBILITY}`,
    auth: 'required',
    access: 'Explorers and club accounts; the person must be visible to you.',
    success: { status: 200, description: 'A page of posts', schema: PostPage },
    errors: { 404: '`NOT_FOUND`: no such explorer, or a block between you' },
  })
  list(@CurrentUser() user: Principal, @Param('userId', { schema: Uuid }) userId: string, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.posts.listPerson(user, userId, query);
  }
}

@Controller({ path: 'clubs/:clubId' })
export class ClubCommunityController {
  constructor(
    private readonly posts: PostsService,
    private readonly memberships: MembershipsService,
    private readonly reports: ClubReportsService,
  ) {}

  @Get('posts')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.listClubPosts',
    summary: 'A club’s community',
    description: `Pinned posts first (on the first page only), then newest first. ${VISIBILITY} Anonymous callers see public posts only.`,
    auth: 'optional',
    access: 'Anyone; members-only posts need a membership, hidden posts the moderators.',
    success: { status: 200, description: 'A page of posts', schema: PostPage },
    errors: { 404: '`NOT_FOUND`: no such club, or suspended' },
  })
  posts_(@CurrentUser() user: Principal | null, @Param('clubId', { schema: Uuid }) clubId: string, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.posts.listClub(user, clubId, query);
  }

  @Post('membership-requests')
  @Can(CommunityPolicy, 'explorer')
  @CLUB
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.requestMembership',
    summary: 'Join a community',
    description: 'Clubs in `open` mode accept at once (`active`); `approval` clubs queue the request (`pending`) and notify their moderators (BR-COM-6).',
    auth: 'required',
    access: 'Explorer accounts.',
    success: { status: 201, description: 'The membership', schema: MembershipView },
    errors: { 404: '`NOT_FOUND`: no such club, or suspended', 409: '`MEMBERSHIP_EXISTS`: already a member or pending' },
  })
  join(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string) {
    return this.memberships.request(user, clubId);
  }

  @Get('membership-requests')
  @Can(CommunityPolicy, 'member')
  @CLUB
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.listMembershipRequests',
    summary: 'Pending membership requests',
    description: 'Oldest first.',
    auth: 'required',
    access: 'Staff with `community.moderate`.',
    success: { status: 200, description: 'A page of requests', schema: MembershipPage },
  })
  requests(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.memberships.requests(user, clubId, query);
  }

  @Get('members')
  @Can(CommunityPolicy, 'member')
  @CLUB
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.listMembers',
    summary: 'Community members',
    description: 'Active members, newest first. Members see only the people visible to them.',
    auth: 'required',
    access: 'Members, and staff with `community.moderate`.',
    success: { status: 200, description: 'A page of members', schema: MembershipPage },
  })
  members(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.memberships.members(user, clubId, query);
  }

  @Delete('members/:userId')
  @Can(CommunityPolicy, 'member')
  @CLUB
  @USER
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.removeMember',
    summary: 'Leave, or remove a member',
    description: 'Your own id: you leave (`left`). Someone else’s: moderators remove them (`removed`).',
    auth: 'required',
    access: 'The member themselves, or staff with `community.moderate`.',
    success: { status: 204, description: 'No longer a member' },
    errors: { 404: '`NOT_FOUND`: not an active member' },
  })
  async removeMember(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @Param('userId', { schema: Uuid }) userId: string): Promise<void> {
    await this.memberships.removeMember(user, clubId, userId);
  }

  @Get('reports')
  @Can(CommunityPolicy, 'member')
  @CLUB
  @ApiEndpoint({
    tag: 'Safety & Reports',
    operationId: 'safety.listClubReports',
    summary: 'Community reports',
    description: 'Reports about posts and comments in this community (Q-40), oldest first, `open` by default. Never who filed them (BR-SAF-4).',
    auth: 'required',
    access: 'Staff with `community.moderate`.',
    success: { status: 200, description: 'A page of reports', schema: ClubReportPage },
  })
  reports_(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string, @Query({ schema: ClubReportsQuery }) query: ClubReportsQuery) {
    return this.reports.list(user, clubId, query);
  }
}

@Controller({ path: 'membership-requests' })
export class MembershipRequestsController {
  constructor(private readonly memberships: MembershipsService) {}

  @Post(':requestId/approve')
  @Can(CommunityPolicy, 'member')
  @ApiParam({ name: 'requestId', description: 'Membership id', schema: { type: 'string', format: 'uuid' } })
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.approveMembershipRequest',
    summary: 'Approve a request',
    description: 'The person becomes an active member and is notified.',
    auth: 'required',
    access: 'Staff with `community.moderate`.',
    success: { status: 200, description: 'The membership', schema: MembershipView },
    errors: { 404: '`NOT_FOUND`', 409: '`MEMBERSHIP_INVALID_STATE`: not pending' },
  })
  approve(@CurrentUser() user: Principal, @Param('requestId', { schema: Uuid }) requestId: string) {
    return this.memberships.approve(user, requestId);
  }

  @Post(':requestId/reject')
  @Can(CommunityPolicy, 'member')
  @ApiParam({ name: 'requestId', description: 'Membership id', schema: { type: 'string', format: 'uuid' } })
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.rejectMembershipRequest',
    summary: 'Reject a request',
    description: 'No notification is sent.',
    auth: 'required',
    access: 'Staff with `community.moderate`.',
    success: { status: 200, description: 'The membership', schema: MembershipView },
    errors: { 404: '`NOT_FOUND`', 409: '`MEMBERSHIP_INVALID_STATE`: not pending' },
  })
  reject(@CurrentUser() user: Principal, @Param('requestId', { schema: Uuid }) requestId: string) {
    return this.memberships.reject(user, requestId);
  }

  @Delete(':requestId')
  @Can(CommunityPolicy, 'explorer')
  @ApiParam({ name: 'requestId', description: 'Membership id', schema: { type: 'string', format: 'uuid' } })
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.withdrawMembershipRequest',
    summary: 'Withdraw a request',
    description: 'Pending requests only.',
    auth: 'required',
    access: 'The requester.',
    success: { status: 204, description: 'Withdrawn' },
    errors: { 404: '`NOT_FOUND`', 409: '`MEMBERSHIP_INVALID_STATE`: not pending' },
  })
  async withdraw(@CurrentUser() user: Principal, @Param('requestId', { schema: Uuid }) requestId: string): Promise<void> {
    await this.memberships.withdraw(user, requestId);
  }
}

@Controller({ path: 'stories' })
export class StoriesController {
  constructor(private readonly stories: StoriesService) {}

  @Post()
  @Can(CommunityPolicy, 'member')
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.createStory',
    summary: 'Publish a story',
    description: 'One of your own `story` uploads; followers see it once the media is approved, until 24 hours after publishing (BR-COM-5, Q-43). Club accounts publish as a club (`actingClubId`).',
    auth: 'required',
    access: 'Explorers as themselves; club accounts as a club (`community.moderate`).',
    success: { status: 201, description: 'The story', schema: StoryView },
    errors: { 422: '`INVALID_POST_MEDIA`: media not yours, not a `story` upload, rejected, or already used' },
  })
  create(@CurrentUser() user: Principal, @Body({ schema: CreateStoryRequest }) body: CreateStoryRequest) {
    return this.stories.create(user, body);
  }

  @Get()
  @Can(CommunityPolicy, 'member')
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.listStoryFeed',
    summary: 'Stories',
    description: 'Unexpired stories of people and clubs you follow (muted clubs left out), and your own, newest first.',
    auth: 'required',
    access: 'Explorers and club accounts.',
    success: { status: 200, description: 'A page of stories', schema: StoryPage },
  })
  feed(@CurrentUser() user: Principal, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.stories.feed(user, query);
  }

  @Delete(':storyId')
  @Can(CommunityPolicy, 'member')
  @ApiParam({ name: 'storyId', description: 'Story id', schema: { type: 'string', format: 'uuid' } })
  @ApiEndpoint({
    tag: 'Community',
    operationId: 'community.deleteStory',
    summary: 'Delete a story',
    description: 'Deletes the story and its media.',
    auth: 'required',
    access: 'The author, or the acting club’s moderators.',
    success: { status: 204, description: 'Deleted' },
    errors: { 404: '`NOT_FOUND`' },
  })
  async remove(@CurrentUser() user: Principal, @Param('storyId', { schema: Uuid }) storyId: string): Promise<void> {
    await this.stories.remove(user, storyId);
  }
}

@Controller({ path: 'reports' })
export class ClubReportActionsController {
  constructor(private readonly reports: ClubReportsService) {}

  @Post(':reportId/resolve')
  @Can(CommunityPolicy, 'member')
  @ApiParam({ name: 'reportId', description: 'Report id', schema: { type: 'string', format: 'uuid' } })
  @ApiEndpoint({
    tag: 'Safety & Reports',
    operationId: 'safety.resolveClubReport',
    summary: 'Resolve a community report',
    description: '`hide` hides the post or comment and actions every open community report about it; `dismiss` closes this report (BR-SAF-3). Audit-logged.',
    auth: 'required',
    access: 'Staff with `community.moderate` of the report’s community.',
    success: { status: 200, description: 'The report', schema: ClubReportView },
    errors: { 404: '`NOT_FOUND`: no such community report', 409: '`REPORT_NOT_OPEN`' },
  })
  resolve(
    @CurrentUser() user: Principal,
    @Param('reportId', { schema: Uuid }) reportId: string,
    @Body({ schema: ResolveClubReportRequest }) body: ResolveClubReportRequest,
    @RequestId() requestId?: string,
  ) {
    return this.reports.resolve(user, reportId, body, requestId);
  }

  @Post(':reportId/escalate')
  @Can(CommunityPolicy, 'member')
  @ApiParam({ name: 'reportId', description: 'Report id', schema: { type: 'string', format: 'uuid' } })
  @ApiEndpoint({
    tag: 'Safety & Reports',
    operationId: 'safety.escalateReport',
    summary: 'Escalate to Hobbi',
    description: 'Hands an open community report to the Hobbi team (BR-SAF-3). The club keeps seeing it, read-only. Audit-logged.',
    auth: 'required',
    access: 'Staff with `community.moderate` of the report’s community.',
    success: { status: 200, description: 'The report', schema: ClubReportView },
    errors: { 404: '`NOT_FOUND`: no such community report', 409: '`REPORT_NOT_OPEN`' },
  })
  escalate(
    @CurrentUser() user: Principal,
    @Param('reportId', { schema: Uuid }) reportId: string,
    @Body({ schema: EscalateReportRequest }) body: EscalateReportRequest,
    @RequestId() requestId?: string,
  ) {
    return this.reports.escalate(user, reportId, body.note, requestId);
  }
}
