import { z } from 'zod';
import { PageInfo, PageQuery } from './common/pagination.js';
import { Timestamp, Uuid } from './common/primitives.js';

/** BR-NTF-2. Some types are produced by later milestones (memberships, messages, campaigns, reviews). */
export const NotificationType = z
  .enum([
    'booking.requested',
    'booking.approved',
    'booking.rejected',
    'booking.cancelled',
    'waitlist.offered',
    'waitlist.offer_expiring',
    'membership.requested',
    'membership.approved',
    'message.received',
    'activity.reminder',
    'session.changed',
    'session.cancelled',
    'announcement',
    'campaign',
    'verification.decided',
    'moderation.decided',
    'review.replied',
    // M13 admin actions (Q-37)
    'club.suspended',
    'club.restored',
    'activity.unpublished',
    'content.removed',
  ])
  .meta({ id: 'NotificationType' });
export type NotificationType = z.infer<typeof NotificationType>;

const EXAMPLE_NOTIFICATION = {
  id: '2f4a6c8e-0b1d-4e3f-9a5b-7c9d1e3f5a7b',
  type: 'booking.approved',
  title: 'Booking approved',
  body: 'Beginner bouldering',
  data: { bookingId: '4d6f8a0c-2e4b-4c6d-8e0f-1a3c5e7b9d2f', sessionId: '8c1e3a5b-7d9f-4b2c-8e4a-6c8e0a2b4d6f', activityId: '3e5a7c9b-1d2f-4a6b-8c0d-2e4f6a8b0c1d' },
  readAt: null,
  createdAt: '2027-01-15T09:00:00Z',
} as const;

export const NotificationView = z
  .object({
    id: Uuid,
    type: NotificationType,
    title: z.string(),
    body: z.string(),
    data: z.record(z.string(), z.string()).meta({ description: 'Ids of the entities concerned (bookingId, sessionId, …), for deep links' }),
    readAt: Timestamp.nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'NotificationView', examples: [EXAMPLE_NOTIFICATION] });
export type NotificationView = z.infer<typeof NotificationView>;

export const NotificationPage = z
  .object({
    data: z.array(NotificationView),
    page: PageInfo,
    unreadCount: z.int().meta({ description: 'All unread notifications of the caller, not just this page' }),
  })
  .meta({ id: 'NotificationPage', examples: [{ data: [EXAMPLE_NOTIFICATION], page: { nextCursor: null, hasMore: false }, unreadCount: 1 }] });
export type NotificationPage = z.infer<typeof NotificationPage>;

export const NotificationsQuery = PageQuery.extend({
  unread: z.stringbool().optional().meta({ description: 'Only unread notifications' }),
});
export type NotificationsQuery = z.infer<typeof NotificationsQuery>;

export const MarkAllReadResult = z
  .object({ markedRead: z.int(), unreadCount: z.int() })
  .meta({ id: 'MarkAllReadResult', examples: [{ markedRead: 3, unreadCount: 0 }] });
export type MarkAllReadResult = z.infer<typeof MarkAllReadResult>;

const EXAMPLE_TOKEN = 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]';

export const RegisterPushDeviceRequest = z
  .strictObject({
    expoPushToken: z
      .string()
      .trim()
      .max(200)
      .regex(/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/, 'An Expo push token, e.g. ExponentPushToken[…]'),
    platform: z.enum(['ios', 'android']),
  })
  .meta({ id: 'RegisterPushDeviceRequest', examples: [{ expoPushToken: EXAMPLE_TOKEN, platform: 'ios' }] });
export type RegisterPushDeviceRequest = z.infer<typeof RegisterPushDeviceRequest>;

export const PushDeviceView = z
  .object({ id: Uuid, platform: z.enum(['ios', 'android']), enabled: z.boolean(), createdAt: Timestamp })
  .meta({
    id: 'PushDeviceView',
    description: 'The token itself is never returned',
    examples: [{ id: '7b9d1f3a-5c7e-4a9b-8d1f-3a5c7e9b1d3f', platform: 'ios', enabled: true, createdAt: '2027-01-10T08:00:00Z' }],
  });
export type PushDeviceView = z.infer<typeof PushDeviceView>;

export const CreateAnnouncementRequest = z
  .strictObject({ message: z.string().trim().min(1).max(500) })
  .meta({ id: 'CreateAnnouncementRequest', examples: [{ message: 'Bring warm clothes: we climb outside today.' }] });
export type CreateAnnouncementRequest = z.infer<typeof CreateAnnouncementRequest>;

export const AnnouncementView = z
  .object({ id: Uuid, sessionId: Uuid, message: z.string(), recipientCount: z.int(), createdAt: Timestamp })
  .meta({
    id: 'AnnouncementView',
    examples: [
      {
        id: '9d1f3a5c-7e9b-4b1d-8f3a-5c7e9b1d3f5a',
        sessionId: '8c1e3a5b-7d9f-4b2c-8e4a-6c8e0a2b4d6f',
        message: 'Bring warm clothes: we climb outside today.',
        recipientCount: 9,
        createdAt: '2027-01-20T10:00:00Z',
      },
    ],
  });
export type AnnouncementView = z.infer<typeof AnnouncementView>;
