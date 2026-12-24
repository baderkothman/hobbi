import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { MessagingModule } from '../messaging/messaging.module.js';
import { ClubSocialController, MySocialController, PeopleController, ReportsController } from './social.controller.js';
import { ReportsService } from './reports.service.js';
import { SocialPolicy } from './social.policy.js';
import { SocialService } from './social.service.js';

/** M7: people, follows, friends, mutual connections, blocks and reports. Blocks live in the global `BlocksModule`. */
@Module({
  imports: [MediaModule, MessagingModule],
  controllers: [PeopleController, ClubSocialController, MySocialController, ReportsController],
  providers: [SocialService, ReportsService, SocialPolicy],
})
export class SocialModule {}
