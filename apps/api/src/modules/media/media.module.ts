import { Module } from '@nestjs/common';
import { MediaController } from './media.controller.js';
import { MediaRepository } from './media.repository.js';
import { MediaService } from './media.service.js';
import { MediaSweeper } from './media.sweeper.js';

@Module({
  controllers: [MediaController],
  providers: [MediaRepository, MediaService, MediaSweeper],
  exports: [MediaService, MediaRepository],
})
export class MediaModule {}
