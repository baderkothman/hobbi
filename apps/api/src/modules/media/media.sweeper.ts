import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AppConfig } from '../../common/config/app-config.module.js';
import { MediaRepository } from './media.repository.js';
import { MediaService } from './media.service.js';

/**
 * Hourly media housekeeping: uploads never completed become `failed`, and rejected media past
 * the appeal window is deleted, objects included. Each step is a single conditional UPDATE, so
 * concurrent runs on several instances cannot process a row twice.
 */
@Injectable()
export class MediaSweeper {
  private readonly logger = new Logger(MediaSweeper.name);

  constructor(
    private readonly repo: MediaRepository,
    private readonly media: MediaService,
    private readonly config: AppConfig,
  ) {}

  @Cron(CronExpression.EVERY_HOUR, { name: 'media-sweep', waitForCompletion: true })
  async run(): Promise<{ expired: number; purged: number }> {
    try {
      const expired = await this.repo.expireStaleUploads();
      await this.media.deleteObjects(expired);
      const purged = await this.repo.purgeRejected(this.config.env.MEDIA_APPEAL_WINDOW_DAYS);
      await this.media.deleteObjects(purged);
      if (expired.length || purged.length) {
        this.logger.log({ msg: 'media sweep', expired: expired.length, purged: purged.length });
      }
      return { expired: expired.length, purged: purged.length };
    } catch (error) {
      this.logger.error({ msg: 'media sweep failed' }, error instanceof Error ? error.stack : String(error));
      return { expired: 0, purged: 0 };
    }
  }
}
