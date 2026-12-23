import { Module } from '@nestjs/common';
import { AdminPolicy } from '../admin/admin.policy.js';
import { MediaModule } from '../media/media.module.js';
import { ModerationController } from './moderation.controller.js';
import { ModerationService } from './moderation.service.js';

@Module({
  imports: [MediaModule],
  controllers: [ModerationController],
  providers: [ModerationService, AdminPolicy],
})
export class ModerationModule {}
