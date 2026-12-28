import type { components } from '@hobbi/types';

export type Participation = components['schemas']['ParticipationView'];

/** The most session ids one `GET /v1/me/participation` accepts. */
export const PARTICIPATION_BATCH_MAX = 50;

/**
 * Splits session ids into the batches `GET /v1/me/participation` accepts, one query each. Each group
 * (say, the recommended picks, or a list that grows with "Load more") is batched on its own and in the
 * order given, so appending to a group changes only its last batch and every earlier batch keeps its
 * query key and cached result. Ids are deduplicated within a group and sorted within a batch.
 */
export function participationBatches(groups: readonly (readonly string[])[], size: number = PARTICIPATION_BATCH_MAX): string[][] {
  const batches: string[][] = [];
  for (const group of groups) {
    const ids = [...new Set(group)];
    for (let i = 0; i < ids.length; i += size) batches.push(ids.slice(i, i + size).sort());
  }
  return batches;
}

/**
 * Where the explorer stands on one session, and the one thing they can do next (UI-UX plan P0.2).
 * Derived only from server state (`GET /v1/me/participation` plus the session's seats), so the
 * activity page, cards and bookings show the same answer on web and native.
 */
export type ParticipationKind =
  | 'open' // nothing yet, seats free
  | 'full' // nothing yet, no seats
  | 'pending'
  | 'approved'
  | 'attended'
  | 'waiting'
  | 'offered'
  | 'ended'; // last booking rejected, cancelled or expired, and nothing active now

export type PrimaryAction = 'request' | 'joinWaitlist' | 'viewRequest' | 'viewTicket' | 'review' | 'viewWaitlist' | 'acceptOffer';
export type SecondaryAction = 'cancelRequest' | 'cancelBooking' | 'leaveWaitlist' | 'declineOffer';

export interface ParticipationState {
  kind: ParticipationKind;
  /** The status to show with `StatusBadge`, or `attended` for the attendance badge. Null: no badge. */
  badge: { domain: 'booking'; status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'expired' } | { domain: 'waitlist'; status: 'waiting' | 'offered' } | { domain: 'attended' } | null;
  primary: PrimaryAction | null;
  secondary: SecondaryAction | null;
  bookingId: string | null;
  entryId: string | null;
  /** Queue position while waiting (1 = next). */
  position: number | null;
  offerExpiresAt: string | null;
}

export interface SessionSeats {
  availableSeats: number;
  /** The session has started or ended: nothing new can be requested. */
  started?: boolean;
}

const base = { bookingId: null, entryId: null, position: null, offerExpiresAt: null } as const;

export function participationAction(session: SessionSeats, p: Participation | null | undefined, now: number = Date.now()): ParticipationState {
  const booking = p?.booking ?? null;
  const entry = p?.waitlist ?? null;
  const ids = { ...base, bookingId: booking?.id ?? null, entryId: entry?.id ?? null };

  if (booking?.status === 'approved') {
    // Check-in opens an hour early (BR-ATT): "attended" and the review wait until the session has started.
    if (booking.attendance === 'present' && session.started) return { ...ids, kind: 'attended', badge: { domain: 'attended' }, primary: 'review', secondary: null };
    return { ...ids, kind: 'approved', badge: { domain: 'booking', status: 'approved' }, primary: 'viewTicket', secondary: session.started ? null : 'cancelBooking' };
  }
  if (booking?.status === 'pending') {
    return { ...ids, kind: 'pending', badge: { domain: 'booking', status: 'pending' }, primary: 'viewRequest', secondary: session.started ? null : 'cancelRequest' };
  }
  // The server refuses an expired offer even before its sweep runs (BR-WL-5), so treat it as gone.
  if (entry?.status === 'offered' && entry.offerExpiresAt && Date.parse(entry.offerExpiresAt) > now) {
    return { ...ids, kind: 'offered', badge: { domain: 'waitlist', status: 'offered' }, primary: 'acceptOffer', secondary: 'declineOffer', offerExpiresAt: entry.offerExpiresAt };
  }
  if (entry?.status === 'waiting') {
    return { ...ids, kind: 'waiting', badge: { domain: 'waitlist', status: 'waiting' }, primary: 'viewWaitlist', secondary: 'leaveWaitlist', position: entry.position };
  }

  const next: PrimaryAction | null = session.started ? null : session.availableSeats > 0 ? 'request' : 'joinWaitlist';
  if (booking && (booking.status === 'rejected' || booking.status === 'cancelled' || booking.status === 'expired')) {
    return { ...ids, kind: 'ended', badge: { domain: 'booking', status: booking.status }, primary: next, secondary: null };
  }
  return { ...ids, kind: session.availableSeats > 0 ? 'open' : 'full', badge: null, primary: next, secondary: null };
}
