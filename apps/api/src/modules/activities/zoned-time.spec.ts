import { expandRecurrence, isValidTimeZone, isoWeekday, localDate, offsetAt, zonedToUtc } from './zoned-time.js';

const iso = (d: Date) => d.toISOString();

describe('zonedToUtc', () => {
  it('converts ordinary local times in winter and summer', () => {
    expect(iso(zonedToUtc('2027-01-15', '18:30', 'Europe/Budapest'))).toBe('2027-01-15T17:30:00.000Z'); // UTC+1
    expect(iso(zonedToUtc('2027-07-15', '18:30', 'Europe/Budapest'))).toBe('2027-07-15T16:30:00.000Z'); // UTC+2
    expect(iso(zonedToUtc('2027-07-15', '09:00', 'America/New_York'))).toBe('2027-07-15T13:00:00.000Z');
    expect(iso(zonedToUtc('2027-07-15', '09:00', 'Asia/Kolkata'))).toBe('2027-07-15T03:30:00.000Z'); // +5:30
  });

  it('shifts a non-existent local time forward (spring forward, Budapest 2027-03-28 02:00 → 03:00)', () => {
    expect(iso(zonedToUtc('2027-03-28', '02:30', 'Europe/Budapest'))).toBe('2027-03-28T01:30:00.000Z'); // = 03:30 local
    expect(iso(zonedToUtc('2027-03-28', '01:59', 'Europe/Budapest'))).toBe('2027-03-28T00:59:00.000Z');
    expect(iso(zonedToUtc('2027-03-28', '03:00', 'Europe/Budapest'))).toBe('2027-03-28T01:00:00.000Z');
  });

  it('takes the first occurrence of a repeated local time (fall back, Budapest 2027-10-31 03:00 → 02:00)', () => {
    expect(iso(zonedToUtc('2027-10-31', '02:30', 'Europe/Budapest'))).toBe('2027-10-31T00:30:00.000Z'); // still UTC+2
    expect(iso(zonedToUtc('2027-10-31', '03:30', 'Europe/Budapest'))).toBe('2027-10-31T02:30:00.000Z'); // now UTC+1
  });

  it('handles the southern hemisphere (Sydney, DST ends 2027-04-04)', () => {
    expect(iso(zonedToUtc('2027-04-03', '10:00', 'Australia/Sydney'))).toBe('2027-04-02T23:00:00.000Z'); // +11
    expect(iso(zonedToUtc('2027-04-05', '10:00', 'Australia/Sydney'))).toBe('2027-04-05T00:00:00.000Z'); // +10
  });
});

describe('helpers', () => {
  it('validates zones, reads offsets, local dates and ISO weekdays', () => {
    expect(isValidTimeZone('Europe/Budapest')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(offsetAt(Date.parse('2027-07-01T12:00:00Z'), 'Europe/Budapest')).toBe(2 * 3_600_000);
    expect(localDate(new Date('2027-01-01T23:30:00Z'), 'Europe/Budapest')).toBe('2027-01-02');
    expect(isoWeekday('2027-01-04')).toBe(1); // Monday
    expect(isoWeekday('2027-01-10')).toBe(7); // Sunday
  });
});

describe('expandRecurrence', () => {
  const base = {
    interval: 1,
    byWeekday: [] as number[],
    endsOn: null,
    localStartTime: '18:30',
    durationMinutes: 90,
    timeZone: 'Europe/Budapest',
  };

  it('weekly on Tue/Thu keeps 18:30 local across the spring DST change', () => {
    const out = expandRecurrence(
      { ...base, frequency: 'weekly', byWeekday: [2, 4], startsOn: '2027-03-22' },
      new Date('2027-03-01T00:00:00Z'),
      new Date('2027-04-02T00:00:00Z'),
    );
    expect(out.map((o) => iso(o.startsAt))).toEqual([
      '2027-03-23T17:30:00.000Z', // Tue, UTC+1
      '2027-03-25T17:30:00.000Z', // Thu, UTC+1
      '2027-03-30T16:30:00.000Z', // Tue, UTC+2 after the change
      '2027-04-01T16:30:00.000Z', // Thu
    ]);
    expect(out[0]!.endsAt.getTime() - out[0]!.startsAt.getTime()).toBe(90 * 60_000);
  });

  it('every second week, and daily every third day, honouring endsOn and the window', () => {
    const fortnightly = expandRecurrence(
      { ...base, frequency: 'weekly', interval: 2, byWeekday: [1], startsOn: '2027-01-04' },
      new Date('2027-01-01T00:00:00Z'),
      new Date('2027-02-15T00:00:00Z'),
    );
    expect(fortnightly.map((o) => localDate(o.startsAt, 'Europe/Budapest'))).toEqual(['2027-01-04', '2027-01-18', '2027-02-01']);

    const daily = expandRecurrence(
      { ...base, frequency: 'daily', interval: 3, startsOn: '2027-01-01', endsOn: '2027-01-10' },
      new Date('2027-01-03T00:00:00Z'),
      new Date('2027-12-31T00:00:00Z'),
    );
    expect(daily.map((o) => localDate(o.startsAt, 'Europe/Budapest'))).toEqual(['2027-01-04', '2027-01-07', '2027-01-10']);
  });

  it('is capped, and empty when the window is before the start', () => {
    const many = expandRecurrence({ ...base, frequency: 'daily', startsOn: '2027-01-01' }, new Date('2027-01-01T00:00:00Z'), new Date('2030-01-01T00:00:00Z'));
    expect(many).toHaveLength(500);
    expect(expandRecurrence({ ...base, frequency: 'daily', startsOn: '2028-01-01' }, new Date('2027-01-01T00:00:00Z'), new Date('2027-06-01T00:00:00Z'))).toEqual([]);
  });
});
