import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MediaModule } from '../media/media.module.js';
import { MessagingModule } from '../messaging/messaging.module.js';
import { AdminAccountsService } from './admin-accounts.service.js';
import { AdminContentService } from './admin-content.service.js';
import { AdminInsightsService } from './admin-insights.service.js';
import {
  AdminActivitiesController,
  AdminClubsController,
  AdminOverviewController,
  AdminReportsController,
  AdminUsersController,
} from './admin.controller.js';
import { AdminPolicy } from './admin.policy.js';

/**
 * M13: platform administration (BR-ADM-1..5). Media moderation and club verification, built in M2
 * and M3, keep their own modules, and so does campaign monitoring (`admin.listCampaigns`, M11).
 */
@Module({
  imports: [AuthModule, MediaModule, MessagingModule],
  controllers: [AdminOverviewController, AdminUsersController, AdminClubsController, AdminActivitiesController, AdminReportsController],
  providers: [AdminAccountsService, AdminContentService, AdminInsightsService, AdminPolicy],
})
export class AdminModule {}
