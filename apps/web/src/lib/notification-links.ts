import type { NotificationTarget } from '@hobbi/api-client';

/** The web route for a notification's target (see `notificationTarget` in @hobbi/api-client). */
export function targetHref(locale: string, target: NotificationTarget): string {
  if (target.kind === 'booking') return `/${locale}/bookings/${target.bookingId}`;
  if (target.kind === 'activity') return `/${locale}/activities/${target.activityId}`;
  if (target.kind === 'media') return `/${locale}/media/${target.mediaId}`;
  if (target.kind === 'verification') return `/${locale}/club/${target.clubId}/verification`;
  return `/${locale}/waitlist/${target.entryId}${target.sessionId ? `?session=${target.sessionId}` : ''}`;
}
