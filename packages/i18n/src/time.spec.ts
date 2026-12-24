import { utcToZonedLocal, zonedToUtc } from './time.js';

describe('venue time', () => {
  it('converts Budapest wall-clock times to UTC in winter and summer', () => {
    expect(zonedToUtc('2027-03-02T18:30', 'Europe/Budapest')).toBe('2027-03-02T17:30:00Z'); // CET +1
    expect(zonedToUtc('2027-07-01T18:30', 'Europe/Budapest')).toBe('2027-07-01T16:30:00Z'); // CEST +2
    expect(zonedToUtc('2027-03-02T18:30', 'Asia/Dubai')).toBe('2027-03-02T14:30:00Z');
    expect(zonedToUtc('2027-03-02T18:30', 'UTC')).toBe('2027-03-02T18:30:00Z');
  });

  it('handles the days the clocks change', () => {
    expect(zonedToUtc('2027-03-28T12:00', 'Europe/Budapest')).toBe('2027-03-28T10:00:00Z'); // after spring forward
    expect(zonedToUtc('2027-10-31T12:00', 'Europe/Budapest')).toBe('2027-10-31T11:00:00Z'); // after fall back
  });

  it('round-trips through the venue zone', () => {
    expect(utcToZonedLocal('2027-03-02T17:30:00Z', 'Europe/Budapest')).toBe('2027-03-02T18:30');
    expect(utcToZonedLocal(zonedToUtc('2027-07-01T09:05', 'America/New_York'), 'America/New_York')).toBe('2027-07-01T09:05');
  });
});
