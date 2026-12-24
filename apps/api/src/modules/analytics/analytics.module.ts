import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module.js';
import { AnalyticsController, ExportsController } from './analytics.controller.js';
import { AnalyticsPolicy } from './analytics.policy.js';
import { AnalyticsService } from './analytics.service.js';
import { ExportsService } from './exports.service.js';

/** M12: club analytics (counts only) and audit-logged CSV exports. */
@Module({
  imports: [BookingsModule],
  controllers: [AnalyticsController, ExportsController],
  providers: [AnalyticsService, ExportsService, AnalyticsPolicy],
})
export class AnalyticsModule {}
