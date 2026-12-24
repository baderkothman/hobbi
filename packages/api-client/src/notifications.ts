import type { components } from '@hobbi/types';

type Notification = Pick<components['schemas']['NotificationView'], 'type' | 'data'>;

/** Where a notification leads. Clients turn this into their own route. */
export type NotificationTarget =
  | { kind: 'booking'; bookingId: string }
  | { kind: 'offer'; entryId: string; sessionId?: string }
  | { kind: 'activity'; activityId: string }
  | { kind: 'verification'; clubId: string }
  | { kind: 'media'; mediaId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function id(data: unknown, key: string): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const value = (data as Record<string, unknown>)[key];
  return typeof value === 'string' && UUID.test(value) ? value : undefined;
}

/**
 * The screen a notification opens, from its `type` and the ids in `data`. `data` is server JSON, so
 * every id is checked to be a UUID string before it becomes part of a link; anything else has no
 * target and the notification just marks as read.
 */
export function notificationTarget(n: Notification): NotificationTarget | null {
  const data: unknown = n.data;
  if (n.type === 'waitlist.offered' || n.type === 'waitlist.offer_expiring') {
    const entryId = id(data, 'entryId');
    if (entryId) {
      const sessionId = id(data, 'sessionId');
      return sessionId ? { kind: 'offer', entryId, sessionId } : { kind: 'offer', entryId };
    }
  }
  if (n.type.startsWith('booking.')) {
    const bookingId = id(data, 'bookingId');
    if (bookingId) return { kind: 'booking', bookingId };
  }
  if (n.type === 'session.cancelled' || n.type === 'session.changed' || n.type === 'activity.reminder') {
    const activityId = id(data, 'activityId');
    if (activityId) return { kind: 'activity', activityId };
  }
  if (n.type === 'verification.decided') {
    const clubId = id(data, 'clubId');
    if (clubId) return { kind: 'verification', clubId };
  }
  if (n.type === 'moderation.decided') {
    const mediaId = id(data, 'mediaId');
    if (mediaId) return { kind: 'media', mediaId };
  }
  return null;
}
