import { PARTICIPATION_BATCH_MAX, participationAction, participationBatches, type Participation } from './participation.js';

const S = '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e';
const NOW = Date.parse('2027-01-19T12:00:00Z');
const b = (status: string, attendance: string | null = null) => ({ sessionId: S, booking: { id: 'b1', status, attendance }, waitlist: null }) as Participation;
const w = (status: string, extra: Partial<NonNullable<Participation['waitlist']>> = {}) =>
  ({ sessionId: S, booking: null, waitlist: { id: 'w1', status, position: null, offerExpiresAt: null, ...extra } }) as Participation;

describe('participationAction (the report’s CTA table, adapted to Hobbi states)', () => {
  it.each([
    ['no record, seats free', { availableSeats: 3 }, null, 'open', null, 'request', null],
    ['no record, full', { availableSeats: 0 }, null, 'full', null, 'joinWaitlist', null],
    ['pending', { availableSeats: 3 }, b('pending'), 'pending', 'pending', 'viewRequest', 'cancelRequest'],
    ['approved', { availableSeats: 0 }, b('approved'), 'approved', 'approved', 'viewTicket', 'cancelBooking'],
    ['approved, absent', { availableSeats: 0 }, b('approved', 'absent'), 'approved', 'approved', 'viewTicket', 'cancelBooking'],
    ['attended', { availableSeats: 0, started: true }, b('approved', 'present'), 'attended', undefined, 'review', null],
    ['checked in early, before the start', { availableSeats: 0 }, b('approved', 'present'), 'approved', 'approved', 'viewTicket', 'cancelBooking'],
    ['waiting', { availableSeats: 0 }, w('waiting', { position: 3 }), 'waiting', 'waiting', 'viewWaitlist', 'leaveWaitlist'],
    ['offered', { availableSeats: 0 }, w('offered', { offerExpiresAt: '2027-01-19T18:40:00Z' }), 'offered', 'offered', 'acceptOffer', 'declineOffer'],
    ['offer past its deadline, full', { availableSeats: 0 }, w('offered', { offerExpiresAt: '2027-01-19T11:00:00Z' }), 'full', null, 'joinWaitlist', null],
    ['cancelled, seats free', { availableSeats: 2 }, b('cancelled'), 'ended', 'cancelled', 'request', null],
    ['rejected, full', { availableSeats: 0 }, b('rejected'), 'ended', 'rejected', 'joinWaitlist', null],
    ['expired after start', { availableSeats: 2, started: true }, b('expired'), 'ended', 'expired', null, null],
    ['pending after start (cannot cancel)', { availableSeats: 2, started: true }, b('pending'), 'pending', 'pending', 'viewRequest', null],
  ] as const)('%s', (_, seats, p, kind, status, primary, secondary) => {
    const s = participationAction(seats, p, NOW);
    expect(s.kind).toBe(kind);
    expect(s.badge && 'status' in s.badge ? s.badge.status : s.badge === null ? null : undefined).toBe(status);
    expect(s.primary).toBe(primary);
    expect(s.secondary).toBe(secondary);
  });

  it('carries ids, queue position and the offer deadline', () => {
    expect(participationAction({ availableSeats: 0 }, w('waiting', { position: 2 }), NOW)).toMatchObject({ entryId: 'w1', position: 2 });
    expect(participationAction({ availableSeats: 0 }, w('offered', { offerExpiresAt: '2027-01-19T18:40:00Z' }), NOW).offerExpiresAt).toBe('2027-01-19T18:40:00Z');
    expect(participationAction({ availableSeats: 0, started: true }, b('approved', 'present'), NOW)).toMatchObject({ bookingId: 'b1', badge: { domain: 'attended' } });
  });

  it('an active booking wins over an old waitlist entry', () => {
    const both = { sessionId: S, booking: { id: 'b1', status: 'pending', attendance: null }, waitlist: { id: 'w1', status: 'accepted', position: null, offerExpiresAt: null } } as Participation;
    expect(participationAction({ availableSeats: 0 }, both, NOW).kind).toBe('pending');
  });
});

describe('participationBatches (one request per batch of at most 50 ids)', () => {
  const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${String(i).padStart(3, '0')}`);

  it('keeps every id, in batches the API accepts', () => {
    const batches = participationBatches([ids('a', 120)]);
    expect(batches.map((b) => b.length)).toEqual([50, 50, 20]);
    expect(batches.flat()).toHaveLength(120);
    expect(Math.max(...batches.map((b) => b.length))).toBeLessThanOrEqual(PARTICIPATION_BATCH_MAX);
  });

  it('appending a page changes only the last batch, so full batches keep their cached queries', () => {
    const picks = ids('p', 6);
    const pages = [ids('a', 20), ids('b', 20), ids('c', 20), ids('d', 20)];
    const before = participationBatches([picks, pages.slice(0, 3).flat()]);
    const after = participationBatches([picks, pages.flat()]);
    expect(before.map((b) => b.length)).toEqual([6, 50, 10]);
    expect(after.map((b) => b.length)).toEqual([6, 50, 30]);
    expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
  });

  it('deduplicates within a group, sorts within a batch, and skips empty groups', () => {
    expect(participationBatches([['b', 'a', 'b'], [], ['c']])).toEqual([['a', 'b'], ['c']]);
    expect(participationBatches([])).toEqual([]);
  });
});
