import { z } from 'zod';
import { ClubSummary } from './activities.js';
import { LocationView } from './clubs.js';
import { paged, PageQuery } from './common/pagination.js';
import { Timestamp, Uuid } from './common/primitives.js';

// ------------------------------------------------------------------ shared

export const BookingStatus = z.enum(['pending', 'approved', 'rejected', 'cancelled', 'expired']).meta({ id: 'BookingStatus' });
export type BookingStatus = z.infer<typeof BookingStatus>;
export const CancelActor = z.enum(['explorer', 'club', 'system']).meta({ id: 'CancelActor' });
export const WaitlistStatus = z
  .enum(['waiting', 'offered', 'accepted', 'declined', 'expired', 'left', 'removed'])
  .meta({ id: 'WaitlistStatus' });
export const AttendanceStatus = z.enum(['present', 'absent', 'excused']).meta({ id: 'AttendanceStatus' });
export const CheckinMethod = z.enum(['manual', 'ticket']).meta({ id: 'CheckinMethod' });

const Reason = z.string().trim().min(3).max(500);

const EXAMPLE_LOCATION = {
  id: '7a3c5e1b-2d4f-4a6b-8c9d-0e1f2a3b4c5d',
  name: 'Main wall',
  addressLine1: 'Váci út 1',
  addressLine2: null,
  city: 'Budapest',
  region: null,
  postalCode: '1132',
  countryCode: 'HU',
  location: { lat: 47.5136, lng: 19.0574 },
  createdAt: '2027-01-05T09:00:00Z',
} as const;
const EXAMPLE_SESSION_REF = {
  id: '8c1e3a5b-7d9f-4b2c-8e4a-6c8e0a2b4d6f',
  startsAt: '2027-01-20T17:30:00Z',
  endsAt: '2027-01-20T19:00:00Z',
  timezone: 'Europe/Budapest',
  status: 'scheduled',
  location: EXAMPLE_LOCATION,
} as const;
const EXAMPLE_ACTIVITY_REF = { id: '3e5a7c9b-1d2f-4a6b-8c0d-2e4f6a8b0c1d', title: 'Beginner bouldering' } as const;
const EXAMPLE_CLUB_REF = { id: '5d2e8c1a-9b7f-4e3d-8c2b-1a0f9e8d7c61', slug: 'budapest-climbing', name: 'Budapest Climbing Collective', verified: true } as const;

export const SessionRef = z
  .object({
    id: Uuid,
    startsAt: Timestamp,
    endsAt: Timestamp,
    timezone: z.string(),
    status: z.enum(['scheduled', 'cancelled', 'completed']),
    location: LocationView.nullable(),
  })
  .meta({ id: 'SessionRef', examples: [EXAMPLE_SESSION_REF] });

export const ActivityRef = z.object({ id: Uuid, title: z.string() }).meta({ id: 'ActivityRef', examples: [EXAMPLE_ACTIVITY_REF] });

/** The explorer as their club sees them. `phone` follows BR-BKG-9. */
export const ParticipantRef = z
  .object({
    userId: Uuid,
    displayName: z.string().meta({ description: '"Deleted user" for anonymized accounts' }),
    phone: z.string().nullable().meta({
      description: 'Only on approved bookings, only for staff with `bookings.manage`, and only until the disclosure window after the session closes (BR-BKG-9)',
    }),
  })
  .meta({ id: 'ParticipantRef', examples: [{ userId: '0b8f9a2e-5c1d-4e3f-8a7b-000000000011', displayName: 'Alex', phone: '+36301234567' }] });

// ----------------------------------------------------------------- bookings

export const CreateBookingRequest = z
  .strictObject({ note: z.string().trim().max(500).optional().meta({ description: 'A message for the club' }) })
  .meta({ id: 'CreateBookingRequest', examples: [{ note: 'First time climbing!' }] });
export type CreateBookingRequest = z.infer<typeof CreateBookingRequest>;

const EXAMPLE_BOOKING = {
  id: '4d6f8a0c-2e4b-4c6d-8e0f-1a3c5e7b9d2f',
  status: 'approved',
  session: EXAMPLE_SESSION_REF,
  activity: EXAMPLE_ACTIVITY_REF,
  club: EXAMPLE_CLUB_REF,
  note: 'First time climbing!',
  cancelledBy: null,
  reason: null,
  decidedAt: '2027-01-15T09:00:00Z',
  cancelledAt: null,
  createdAt: '2027-01-14T18:00:00Z',
  ticketAvailable: true,
  explorer: null,
  attendance: null,
} as const;

export const BookingView = z
  .object({
    id: Uuid,
    status: BookingStatus,
    session: SessionRef,
    activity: ActivityRef,
    club: ClubSummary,
    note: z.string().nullable(),
    cancelledBy: CancelActor.nullable(),
    reason: z.string().nullable().meta({ description: 'Rejection or cancellation reason' }),
    decidedAt: Timestamp.nullable(),
    cancelledAt: Timestamp.nullable(),
    createdAt: Timestamp,
    ticketAvailable: z.boolean().meta({ description: 'True when approved: the ticket and calendar file can be fetched' }),
    explorer: ParticipantRef.nullable().meta({ description: 'For club staff only; null for the explorer' }),
    attendance: AttendanceStatus.nullable(),
  })
  .meta({ id: 'BookingView', examples: [EXAMPLE_BOOKING] });
export type BookingView = z.infer<typeof BookingView>;

export const BookingPage = paged(BookingView, 'BookingPage', { examples: [{ data: [EXAMPLE_BOOKING], page: { nextCursor: null, hasMore: false } }] });
export type BookingPage = z.infer<typeof BookingPage>;

export const MyBookingsQuery = PageQuery.extend({
  status: BookingStatus.optional(),
  when: z.enum(['upcoming', 'past']).optional().meta({ description: 'Upcoming: soonest first. Past: most recent first. Default: newest bookings first.' }),
});
export type MyBookingsQuery = z.infer<typeof MyBookingsQuery>;

export const ClubBookingsQuery = PageQuery.extend({
  status: BookingStatus.optional(),
  sessionId: Uuid.optional(),
  activityId: Uuid.optional(),
});
export type ClubBookingsQuery = z.infer<typeof ClubBookingsQuery>;

export const RejectBookingRequest = z
  .strictObject({ reason: Reason.optional() })
  .meta({ id: 'RejectBookingRequest', examples: [{ reason: 'This session is for members only.' }] });
export type RejectBookingRequest = z.infer<typeof RejectBookingRequest>;

export const CancelBookingRequest = z
  .strictObject({ reason: Reason.optional().meta({ description: 'Required when club staff cancel' }) })
  .meta({ id: 'CancelBookingRequest', examples: [{ reason: 'The instructor is ill.' }] });
export type CancelBookingRequest = z.infer<typeof CancelBookingRequest>;

export const TicketView = z
  .object({
    bookingId: Uuid,
    ticketCode: z.string().meta({ description: '128-bit random code (base32): show it as a QR code; staff check it in' }),
    session: SessionRef,
    activity: ActivityRef,
    club: ClubSummary,
    holderName: z.string(),
  })
  .meta({
    id: 'TicketView',
    examples: [
      {
        bookingId: EXAMPLE_BOOKING.id,
        ticketCode: 'K7Q2M4XZ3P3R5T6VW6YB2C4DFG',
        session: EXAMPLE_SESSION_REF,
        activity: EXAMPLE_ACTIVITY_REF,
        club: EXAMPLE_CLUB_REF,
        holderName: 'Alex',
      },
    ],
  });
export type TicketView = z.infer<typeof TicketView>;

// ---------------------------------------------------------------- waitlists

const EXAMPLE_ENTRY = {
  id: '6b8d0f2a-4c6e-4a8b-9c1d-3e5f7a9b1c3d',
  status: 'offered',
  session: EXAMPLE_SESSION_REF,
  activity: EXAMPLE_ACTIVITY_REF,
  club: EXAMPLE_CLUB_REF,
  position: null,
  offeredAt: '2027-01-19T08:00:00Z',
  offerExpiresAt: '2027-01-19T20:00:00Z',
  bookingId: null,
  createdAt: '2027-01-16T12:00:00Z',
  user: null,
} as const;

export const WaitlistEntryView = z
  .object({
    id: Uuid,
    status: WaitlistStatus,
    session: SessionRef,
    activity: ActivityRef,
    club: ClubSummary,
    position: z.int().nullable().meta({ description: '1 = next in line; only while `waiting`, computed on request' }),
    offeredAt: Timestamp.nullable(),
    offerExpiresAt: Timestamp.nullable().meta({ description: 'Accept before this, or the seat passes to the next person' }),
    bookingId: Uuid.nullable().meta({ description: 'The pending booking created by accepting' }),
    createdAt: Timestamp,
    user: z
      .object({ userId: Uuid, displayName: z.string() })
      .nullable()
      .meta({ description: 'For club staff only' }),
  })
  .meta({ id: 'WaitlistEntryView', examples: [EXAMPLE_ENTRY] });
export type WaitlistEntryView = z.infer<typeof WaitlistEntryView>;

export const WaitlistEntryPage = paged(WaitlistEntryView, 'WaitlistEntryPage', {
  examples: [{ data: [EXAMPLE_ENTRY], page: { nextCursor: null, hasMore: false } }],
});
export type WaitlistEntryPage = z.infer<typeof WaitlistEntryPage>;

export const MyWaitlistQuery = PageQuery.extend({
  sessionId: Uuid.optional(),
  active: z.stringbool().optional().meta({ description: 'Only `waiting` and `offered` entries' }),
});
export type MyWaitlistQuery = z.infer<typeof MyWaitlistQuery>;

export const SessionWaitlistQuery = PageQuery.extend({
  status: WaitlistStatus.optional().meta({ description: 'Default: waiting and offered, in queue order' }),
});
export type SessionWaitlistQuery = z.infer<typeof SessionWaitlistQuery>;

// --------------------------------------------------------------- attendance

const EXAMPLE_PARTICIPANT = {
  bookingId: EXAMPLE_BOOKING.id,
  explorer: { userId: '0b8f9a2e-5c1d-4e3f-8a7b-000000000011', displayName: 'Alex', phone: '+36301234567' },
  note: 'First time climbing!',
  attendance: { status: 'present', method: 'ticket', recordedAt: '2027-01-20T17:25:00Z' },
} as const;

export const AttendanceView = z
  .object({ status: AttendanceStatus, method: CheckinMethod, recordedAt: Timestamp })
  .meta({ id: 'AttendanceView', examples: [EXAMPLE_PARTICIPANT.attendance] });
export type AttendanceView = z.infer<typeof AttendanceView>;

export const ParticipantView = z
  .object({ bookingId: Uuid, explorer: ParticipantRef, note: z.string().nullable(), attendance: AttendanceView.nullable() })
  .meta({ id: 'ParticipantView', examples: [EXAMPLE_PARTICIPANT] });
export type ParticipantView = z.infer<typeof ParticipantView>;

export const ParticipantPage = paged(ParticipantView, 'ParticipantPage', {
  examples: [{ data: [EXAMPLE_PARTICIPANT], page: { nextCursor: null, hasMore: false } }],
});
export type ParticipantPage = z.infer<typeof ParticipantPage>;

export const RecordAttendanceRequest = z
  .strictObject({ status: AttendanceStatus })
  .meta({ id: 'RecordAttendanceRequest', examples: [{ status: 'present' }] });
export type RecordAttendanceRequest = z.infer<typeof RecordAttendanceRequest>;

export const CheckInRequest = z
  .strictObject({
    // 8 characters (FD-17), optionally split by a hyphen or space, or a 26-character code issued before FD-17.
    ticketCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^(?:[A-HJKMNP-Z2-9]{4}[- ]?[A-HJKMNP-Z2-9]{4}|[A-Z2-7]{26})$/, 'An 8-character ticket code'),
  })
  .meta({ id: 'CheckInRequest', examples: [{ ticketCode: 'K7QX2M9D' }] });
export type CheckInRequest = z.infer<typeof CheckInRequest>;

export const CheckInResult = z
  .object({ bookingId: Uuid, explorer: ParticipantRef, attendance: AttendanceView, alreadyCheckedIn: z.boolean() })
  .meta({
    id: 'CheckInResult',
    examples: [{ bookingId: EXAMPLE_BOOKING.id, explorer: EXAMPLE_PARTICIPANT.explorer, attendance: EXAMPLE_PARTICIPANT.attendance, alreadyCheckedIn: false }],
  });
export type CheckInResult = z.infer<typeof CheckInResult>;

// ------------------------------------------------------------ participation

/** `?sessionId=a` gives a string and `?sessionId=a&sessionId=b` an array: normalise to an array. */
const sessionIds = z.preprocess(
  (value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
  z.array(Uuid).min(1).max(50),
);

export const MyParticipationQuery = z.object({
  sessionId: sessionIds.meta({ description: 'Up to 50 session ids; repeat the parameter' }),
});
export type MyParticipationQuery = z.infer<typeof MyParticipationQuery>;

export const ParticipationView = z
  .object({
    sessionId: Uuid,
    booking: z
      .object({ id: Uuid, status: BookingStatus, attendance: AttendanceStatus.nullable() })
      .nullable()
      .meta({ description: 'The caller’s latest booking for the session' }),
    waitlist: z
      .object({
        id: Uuid,
        status: WaitlistStatus,
        position: z.int().nullable().meta({ description: '1 = next in line; only while `waiting`' }),
        offerExpiresAt: Timestamp.nullable(),
      })
      .nullable()
      .meta({ description: 'The caller’s latest waitlist entry for the session' }),
  })
  .meta({
    id: 'ParticipationView',
    description: 'Where the caller stands on one session. Sessions they never touched are left out.',
    examples: [
      {
        sessionId: '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e',
        booking: { id: '4d6f8a0c-2e4b-4c6d-8e0f-1a3c5e7b9d2f', status: 'pending', attendance: null },
        waitlist: null,
      },
    ],
  });
export type ParticipationView = z.infer<typeof ParticipationView>;

export const ParticipationList = z.object({ data: z.array(ParticipationView) }).meta({
  id: 'ParticipationList',
  examples: [
    {
      data: [
        {
          sessionId: '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e',
          booking: { id: '4d6f8a0c-2e4b-4c6d-8e0f-1a3c5e7b9d2f', status: 'pending', attendance: null },
          waitlist: null,
        },
      ],
    },
  ],
});
export type ParticipationList = z.infer<typeof ParticipationList>;
