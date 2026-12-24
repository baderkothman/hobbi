import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { BroadcastsController, ConversationsController } from './messaging.controller.js';
import { MessagingPolicy } from './messaging.policy.js';
import { MessagingService } from './messaging.service.js';

/** M8: conversations, messages, read state, mute and broadcasts. Delivery goes through the global `RealtimeModule`. */
@Module({
  imports: [MediaModule],
  controllers: [ConversationsController, BroadcastsController],
  providers: [MessagingService, MessagingPolicy],
  exports: [MessagingService],
})
export class MessagingModule {}
