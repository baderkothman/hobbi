import { Module } from '@nestjs/common';
import { AdminPolicy } from '../admin/admin.policy.js';
import { AdminCampaignsController, CampaignsController, ClubCampaignsController } from './campaigns.controller.js';
import { CampaignsPolicy } from './campaigns.policy.js';
import { CampaignsService } from './campaigns.service.js';

/** M11: campaign drafts, sending and scheduling with an idempotent fan-out, and the admin view. */
@Module({
  controllers: [ClubCampaignsController, CampaignsController, AdminCampaignsController],
  providers: [CampaignsService, CampaignsPolicy, AdminPolicy],
})
export class CampaignsModule {}
