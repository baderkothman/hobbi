import { Global, Module } from '@nestjs/common';
import { AnnouncementsController, NotificationsController, PushDevicesController } from './notifications.controller.js';
import { AnnouncementsService, PushDevicesService, RemindersSweeper } from './notifications-extras.service.js';
import { NotificationEvents } from './notification-events.js';
import { NotificationsService } from './notifications.service.js';
import { PushDelivery } from './push-delivery.js';
import { PushTransportHolder } from './push-transport.js';

/**
 * M6: in-app notifications, push devices, push delivery through the outbox, activity reminders
 * and session announcements. Global, so every module can produce notifications.
 */
@Global()
@Module({
  controllers: [NotificationsController, PushDevicesController, AnnouncementsController],
  providers: [NotificationsService, NotificationEvents, PushTransportHolder, PushDelivery, PushDevicesService, AnnouncementsService, RemindersSweeper],
  exports: [NotificationsService, PushTransportHolder],
})
export class NotificationsModule {}
