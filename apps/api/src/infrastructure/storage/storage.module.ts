import { Module } from '@nestjs/common';
import { InMemoryDisk, S3Disk, StorageModule } from '@nestjs/storage';
import { AppConfig } from '../../common/config/app-config.module.js';

export const MEDIA_DISK = 'media';

/**
 * Private object storage (D-007): MinIO locally, Cloudflare R2 when hosted. Objects are only ever
 * reached through short-lived presigned URLs; nothing is served publicly.
 */
@Module({
  imports: [
    StorageModule.forRootAsync({
      inject: [AppConfig],
      useFactory: ({ env }: AppConfig) => ({
        default: MEDIA_DISK,
        disks: {
          [MEDIA_DISK]:
            env.STORAGE_DRIVER === 'memory'
              ? new InMemoryDisk()
              : new S3Disk({
                  bucket: env.STORAGE_BUCKET!,
                  region: env.STORAGE_REGION,
                  endpoint: env.STORAGE_ENDPOINT!,
                  forcePathStyle: env.STORAGE_FORCE_PATH_STYLE,
                  credentials: {
                    accessKeyId: env.STORAGE_ACCESS_KEY_ID!,
                    secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY!,
                  },
                  timeout: '15s',
                }),
        },
      }),
    }),
  ],
})
export class AppStorageModule {}
