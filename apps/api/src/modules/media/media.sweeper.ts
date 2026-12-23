import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AppConfig } from '../../common/config/app-config.module.js';
import { MediaRepository } from './media.repository.js';
import { StorageDisk } from '@nestjs/storage';
import { MediaService, STAGING_PREFIX, stagingKeyFor } from './media.service.js';

/** Staging objects older than this are orphans (the upload URL lives about 10 minutes). */
const STAGING_ORPHAN_AGE_MS = 2 * 3_600_000;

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
    private readonly disk: StorageDisk,
  ) {}

  @Cron(CronExpression.EVERY_HOUR, { name: 'media-sweep', waitForCompletion: true })
  async run(): Promise<{ expired: number; purged: number; orphans: number }> {
    try {
      const expired = await this.repo.expireStaleUploads();
      await this.media.deleteObjects([...expired, ...expired.map(stagingKeyFor)]);
      const purged = await this.repo.purgeRejected(this.config.env.MEDIA_APPEAL_WINDOW_DAYS);
      await this.media.deleteObjects([...purged, ...purged.map(stagingKeyFor)]);
      const orphans = await this.sweepStaging();
      if (expired.length || purged.length || orphans) {
        this.logger.log({ msg: 'media sweep', expired: expired.length, purged: purged.length, orphans });
      }
      return { expired: expired.length, purged: purged.length, orphans };
    } catch (error) {
      this.logger.error({ msg: 'media sweep failed' }, error instanceof Error ? error.stack : String(error));
      return { expired: 0, purged: 0, orphans: 0 };
    }
  }

  /** Deletes staging objects left behind, e.g. by a re-upload to an old URL after completion. */
  private async sweepStaging(): Promise<number> {
    const cutoff = Date.now() - STAGING_ORPHAN_AGE_MS;
    const old: string[] = [];
    for await (const entry of this.disk.listAll({ prefix: STAGING_PREFIX })) {
      if (entry.lastModified.getTime() < cutoff) old.push(entry.key);
    }
    await this.media.deleteObjects(old);
    return old.length;
  }
}
