import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { AuthorizationModule } from '@nestjs/authorization';
import { ScheduleModule } from '@nestjs/schedule';
import { createObserveModule } from '@nestjs/observe';
import { AppConfig, AppConfigModule } from './common/config/app-config.module.js';
import { ProblemDetailsFilter } from './common/http/problem-details.filter.js';
import { ResponseSchemaInterceptor } from './common/http/response-schema.interceptor.js';
import { ProblemValidationPipe } from './common/http/validation.js';
import { ThrottlingModule } from './common/throttling/throttling.module.js';
import { DatabaseModule } from './database/database.module.js';
import { AppMailModule } from './infrastructure/mail/mail.module.js';
import { AppStorageModule } from './infrastructure/storage/storage.module.js';
import { AuditModule } from './common/audit/audit-log.service.js';
import { PaginationModule } from './common/pagination/pagination.module.js';
import { AccountsModule } from './modules/accounts/accounts.module.js';
import { ActivitiesModule } from './modules/activities/activities.module.js';
import { BookingsModule } from './modules/bookings/bookings.module.js';
import { SeatLedgerModule } from './modules/bookings/seat-ledger.js';
import { AppIdempotencyModule } from './infrastructure/idempotency/idempotency.module.js';
import { AppOutboxModule } from './infrastructure/outbox/outbox.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { BlocksModule } from './modules/social/blocks.service.js';
import { SocialModule } from './modules/social/social.module.js';
import { MessagingModule } from './modules/messaging/messaging.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { CommunityModule } from './modules/community/community.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { CampaignsModule } from './modules/campaigns/campaigns.module.js';
import { AnalyticsModule } from './modules/analytics/analytics.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { ClubAccessModule } from './modules/clubs/club-access.service.js';
import { ClubsModule } from './modules/clubs/clubs.module.js';
import { ModerationModule } from './modules/moderation/moderation.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CategoriesModule } from './modules/categories/categories.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // NestJS Observe stays unlinked (DECISIONS D-011): it sends nothing until OBSERVE_APP_KEY is set.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'api',
    }),
    AppConfigModule,
    DatabaseModule,
    AppStorageModule,
    AppMailModule,
    // Guard order matters: authentication (global guard, deny-by-default for anonymous callers),
    // then authorization (deny-by-default policies, D-003), then rate limiting keyed by the user.
    AuthModule,
    AuthorizationModule.forRoot(),
    ThrottlingModule,
    AppIdempotencyModule,
    AppOutboxModule,
    ScheduleModule.forRootAsync({
      inject: [AppConfig],
      useFactory: ({ env }: AppConfig) => ({ cronJobs: env.JOBS_ENABLED, intervals: env.JOBS_ENABLED, timeouts: env.JOBS_ENABLED }),
    }),
    HealthModule,
    AuditModule,
    PaginationModule,
    CategoriesModule,
    AccountsModule,
    ClubAccessModule,
    MediaModule,
    ModerationModule,
    ClubsModule,
    RealtimeModule,
    NotificationsModule,
    BlocksModule,
    SeatLedgerModule,
    ActivitiesModule,
    BookingsModule,
    SocialModule,
    MessagingModule,
    CommunityModule,
    ReviewsModule,
    CampaignsModule,
    AnalyticsModule,
    AdminModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    { provide: APP_PIPE, useClass: ProblemValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ResponseSchemaInterceptor },
  ],
})
export class AppModule {}
