import { describe, expect, it } from 'vitest';
import { notificationTarget } from './notifications.js';

const A = '3f6c2a9e-8d41-4c1b-9f0a-2b7e5d4c1a90';
const B = '8c1e3a5b-7d9f-4b2c-8e4a-6c8e0a2b4d6f';

describe('notificationTarget', () => {
  it('opens the offer screen for a waitlist offer, carrying the session when present', () => {
    expect(notificationTarget({ type: 'waitlist.offered', data: { entryId: A, sessionId: B } })).toEqual({ kind: 'offer', entryId: A, sessionId: B });
    expect(notificationTarget({ type: 'waitlist.offer_expiring', data: { entryId: A } })).toEqual({ kind: 'offer', entryId: A });
  });

  it('opens the booking for booking decisions', () => {
    for (const type of ['booking.approved', 'booking.rejected', 'booking.cancelled', 'booking.requested'] as const)
      expect(notificationTarget({ type, data: { bookingId: A, sessionId: B } })).toEqual({ kind: 'booking', bookingId: A });
  });

  it('opens the activity for session changes and reminders', () => {
    expect(notificationTarget({ type: 'session.cancelled', data: { activityId: A } })).toEqual({ kind: 'activity', activityId: A });
  });

  it('opens the club verification screen when a decision arrives', () => {
    expect(notificationTarget({ type: 'verification.decided', data: { clubId: A, verificationRequestId: B } })).toEqual({ kind: 'verification', clubId: A });
    expect(notificationTarget({ type: 'verification.decided', data: { clubId: 'nope' } })).toBeNull();
    expect(notificationTarget({ type: 'moderation.decided', data: { mediaId: A, caseId: B } })).toEqual({ kind: 'media', mediaId: A });
    expect(notificationTarget({ type: 'moderation.decided', data: { caseId: B } })).toBeNull();
  });

  it('never builds a link from ids that are not UUID strings', () => {
    expect(notificationTarget({ type: 'waitlist.offered', data: { entryId: '../../admin' } })).toBeNull();
    expect(notificationTarget({ type: 'booking.approved', data: { bookingId: 42 } })).toBeNull();
    expect(notificationTarget({ type: 'booking.approved', data: null as never })).toBeNull();
    expect(notificationTarget({ type: 'waitlist.offered', data: { entryId: A, sessionId: 'x' } })).toEqual({ kind: 'offer', entryId: A });
  });

  it('has no target for types without a screen yet', () => {
    expect(notificationTarget({ type: 'message.received', data: { conversationId: A } })).toBeNull();
    expect(notificationTarget({ type: 'campaign', data: {} })).toBeNull();
  });
});
