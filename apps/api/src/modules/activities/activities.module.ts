import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { ActivitiesController, ClubDiscoveryController, SeriesController, SessionsController } from './activities.controller.js';
import { ActivitiesService } from './activities.service.js';
import { DiscoveryPolicy } from './discovery.policy.js';
import { DiscoveryService } from './discovery.service.js';
import { SeriesService } from './series.service.js';
import { SessionsService } from './sessions.service.js';

/** M4: activities, sessions, recurring series and public discovery. */
@Module({
  imports: [MediaModule],
  controllers: [ActivitiesController, ClubDiscoveryController, SessionsController, SeriesController],
  providers: [ActivitiesService, SessionsService, SeriesService, DiscoveryService, DiscoveryPolicy],
})
export class ActivitiesModule {}
