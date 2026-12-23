import { Module } from '@nestjs/common';
import { AdminPolicy } from '../admin/admin.policy.js';
import { MediaModule } from '../media/media.module.js';
import { ClubPolicy } from './club.policy.js';
import { ClubsController, ManagerInvitationsController, MyClubsController } from './clubs.controller.js';
import { ClubsService } from './clubs.service.js';
import { StaffService } from './staff.service.js';
import { SubscriptionsService } from './subscriptions.service.js';
import {
  AdminClubsController,
  ClubVerificationController,
  VerificationResponsesController,
} from './verification.controller.js';
import { VerificationService } from './verification.service.js';

@Module({
  imports: [MediaModule],
  controllers: [
    MyClubsController,
    ManagerInvitationsController,
    ClubVerificationController,
    VerificationResponsesController,
    AdminClubsController,
    ClubsController,
  ],
  providers: [ClubsService, StaffService, SubscriptionsService, VerificationService, ClubPolicy, AdminPolicy],
  exports: [ClubsService],
})
export class ClubsModule {}
