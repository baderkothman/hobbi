import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiParam } from '@nestjs/swagger';
import {
  AnnouncementView,
  CreateAnnouncementRequest,
  MarkAllReadResult,
  NotificationPage,
  NotificationsQuery,
  NotificationView,
  PushDeviceView,
  RegisterPushDeviceRequest,
  Uuid,
} from '@hobbi/validation';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { AnnouncementRequest } from '../../common/throttling/throttling.module.js';
import { AllowPendingDeletion } from '../auth/account-status.interceptor.js';
import type { Principal } from '../auth/principal.js';
import { AnnouncementsService, PushDevicesService } from './notifications-extras.service.js';
import { NotificationsService } from './notifications.service.js';

const uuidParam = (name: string, description: string) => ApiParam({ name, description, schema: { type: 'string', format: 'uuid' } });
const OWN = 'Any signed-in account; its own notifications only.';

@Controller({ path: 'notifications' })
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @Can.Anyone()
  @ApiEndpoint({
    tag: 'Notifications',
    operationId: 'notifications.list',
    summary: 'List my notifications',
    description:
      'Newest first, with `unreadCount` for the badge. `data` carries the ids of the entities concerned for deep links; texts are short and never include phone numbers or email addresses (BR-NTF-5).',
    auth: 'required',
    access: OWN,
    success: { status: 200, description: 'A page of notifications', schema: NotificationPage },
  })
  list(@CurrentUser() user: Principal, @Query({ schema: NotificationsQuery }) query: NotificationsQuery) {
    return this.notifications.list(user, query);
  }

  @Post('read-all')
  @Can.Anyone()
  @ApiEndpoint({
    tag: 'Notifications',
    operationId: 'notifications.markAllRead',
    summary: 'Mark all as read',
    description: 'Marks every unread notification of the caller as read.',
    auth: 'required',
    access: OWN,
    success: { status: 200, description: 'How many were marked', schema: MarkAllReadResult },
  })
  markAllRead(@CurrentUser() user: Principal) {
    return this.notifications.markAllRead(user);
  }

  @Post(':notificationId/read')
  @Can.Anyone()
  @uuidParam('notificationId', 'Notification id')
  @ApiEndpoint({
    tag: 'Notifications',
    operationId: 'notifications.markRead',
    summary: 'Mark as read',
    description: 'Idempotent: marking it again keeps the first read time.',
    auth: 'required',
    access: OWN,
    success: { status: 200, description: 'The notification', schema: NotificationView },
    errors: { 404: '`NOT_FOUND`: no such notification of the caller' },
  })
  markRead(@CurrentUser() user: Principal, @Param('notificationId', { schema: Uuid }) notificationId: string) {
    return this.notifications.markRead(user, notificationId);
  }

  @Delete(':notificationId')
  @Can.Anyone()
  @uuidParam('notificationId', 'Notification id')
  @ApiEndpoint({
    tag: 'Notifications',
    operationId: 'notifications.delete',
    summary: 'Dismiss a notification',
    description: 'Deletes it from the caller’s list. A push not yet sent for it is skipped.',
    auth: 'required',
    access: OWN,
    success: { status: 204, description: 'Deleted' },
    errors: { 404: '`NOT_FOUND`: no such notification of the caller' },
  })
  async remove(@CurrentUser() user: Principal, @Param('notificationId', { schema: Uuid }) notificationId: string): Promise<void> {
    await this.notifications.remove(user, notificationId);
  }
}

@Controller({ path: 'push-devices' })
export class PushDevicesController {
  constructor(private readonly devices: PushDevicesService) {}

  @Post()
  @Can.Anyone()
  @ApiEndpoint({
    tag: 'Notifications',
    operationId: 'notifications.registerPushDevice',
    summary: 'Register a push device',
    description:
      'Registers the app’s Expo push token for the caller. Registering a known token moves it to the caller and enables it again (a phone signed in to another account, or a token Expo had reported as unregistered). The token is never returned.',
    auth: 'required',
    access: 'Any signed-in account.',
    success: { status: 200, description: 'The device', schema: PushDeviceView },
  })
  register(@CurrentUser() user: Principal, @Body({ schema: RegisterPushDeviceRequest }) body: RegisterPushDeviceRequest) {
    return this.devices.register(user, body);
  }

  @Delete(':deviceId')
  @Can.Anyone()
  // Signing out must work during the deletion grace period too: this only removes data (BR-ACC-8).
  @AllowPendingDeletion()
  @uuidParam('deviceId', 'Device id')
  @ApiEndpoint({
    tag: 'Notifications',
    operationId: 'notifications.unregisterPushDevice',
    summary: 'Unregister a push device',
    description: 'Stops pushes to that device, for example on sign-out.',
    auth: 'required',
    access: 'The account the device belongs to, also while its deletion is pending.',
    success: { status: 204, description: 'Unregistered' },
    errors: { 404: '`NOT_FOUND`: no such device of the caller' },
  })
  async unregister(@CurrentUser() user: Principal, @Param('deviceId', { schema: Uuid }) deviceId: string): Promise<void> {
    await this.devices.unregister(user, deviceId);
  }
}

@Controller({ path: 'sessions/:sessionId/announcements' })
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Post()
  @Can.Anyone()
  @AnnouncementRequest()
  @uuidParam('sessionId', 'Session id')
  @ApiEndpoint({
    tag: 'Attendance',
    operationId: 'attendance.sendAnnouncement',
    summary: 'Send an announcement to participants',
    description:
      'Notifies every approved participant of the session, in the app and by push (BR-ATT-3). It is not a chat message. The text travels in the notification, so keep it short (500 characters). Allowed until 7 days after the session ends, not for cancelled sessions; limited per account per hour.',
    auth: 'required',
    access: 'Club staff with `bookings.manage`.',
    success: { status: 201, description: 'The announcement and how many participants it reached', schema: AnnouncementView },
    errors: {
      403: '`FORBIDDEN`: not this club’s staff, or missing `bookings.manage`',
      404: '`NOT_FOUND`: no such session',
      409: '`SESSION_INVALID_STATE`: cancelled, or ended more than 7 days ago',
    },
  })
  send(
    @CurrentUser() user: Principal,
    @Param('sessionId', { schema: Uuid }) sessionId: string,
    @Body({ schema: CreateAnnouncementRequest }) body: CreateAnnouncementRequest,
  ) {
    return this.announcements.send(user, sessionId, body.message);
  }
}
