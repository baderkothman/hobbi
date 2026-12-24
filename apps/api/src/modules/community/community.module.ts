import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { ClubReportsService } from './club-reports.service.js';
import {
  ClubCommunityController,
  ClubReportActionsController,
  CommentsController,
  FeedController,
  MembershipRequestsController,
  PersonPostsController,
  PostsController,
  StoriesController,
} from './community.controller.js';
import { CommunityPolicy } from './community.policy.js';
import { MembershipsService } from './memberships.service.js';
import { PostsService } from './posts.service.js';
import { StoriesService } from './stories.service.js';

/** M9: posts, likes, comments, stories, memberships, pinning and hiding, and community reports. */
@Module({
  imports: [MediaModule],
  controllers: [
    FeedController,
    PostsController,
    CommentsController,
    PersonPostsController,
    ClubCommunityController,
    MembershipRequestsController,
    StoriesController,
    ClubReportActionsController,
  ],
  providers: [PostsService, StoriesService, MembershipsService, ClubReportsService, CommunityPolicy],
  exports: [PostsService],
})
export class CommunityModule {}
