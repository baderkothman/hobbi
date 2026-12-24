import { newTicketCode } from './ticket-code.js';
import { buildCalendar, escapeText, foldLine } from './ics.js';

describe('iCalendar helpers (RFC 5545)', () => {
  it('escapes text so club input cannot inject properties', () => {
    expect(escapeText('a\\b;c,d\ne\r\nf')).toBe(String.raw`a\\b\;c\,d\ne\nf`);
    expect(escapeText('bell\u0007 ok')).toBe('bell ok');
  });

  it('folds at 75 octets without splitting characters', () => {
    const line = `SUMMARY:${'é'.repeat(100)}`;
    const parts = foldLine(line).split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(Buffer.byteLength(part)).toBeLessThanOrEqual(75);
    expect(parts.slice(1).every((p) => p.startsWith(' '))).toBe(true);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join('')).toBe(line);
  });

  it('builds a UTC event with CRLF line endings', () => {
    const ics = buildCalendar({
      uid: 'booking-1@hobbi',
      title: 'Night climb, part 2',
      description: 'Booked on Hobbi.',
      location: 'Wall, Fő utca 1, Budapest',
      startsAt: new Date('2027-01-20T17:30:00Z'),
      endsAt: new Date('2027-01-20T19:00:00Z'),
      stamp: new Date('2027-01-10T08:00:00.123Z'),
      cancelled: false,
    });
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.split('\r\n')).toEqual(
      expect.arrayContaining(['DTSTART:20270120T173000Z', 'DTEND:20270120T190000Z', 'DTSTAMP:20270110T080000Z', 'SUMMARY:Night climb\\, part 2', 'STATUS:CONFIRMED']),
    );
    expect(ics).not.toMatch(/[^\r]\n/);
  });
});

describe('newTicketCode', () => {
  it('is 26 base32 characters carrying 128 random bits', () => {
    const codes = new Set(Array.from({ length: 2000 }, newTicketCode));
    expect(codes.size).toBe(2000);
    for (const code of codes) expect(code).toMatch(/^[A-Z2-7]{25}[A-Z2-7]$/);
    // 128 bits = 25 full characters + 3 bits: the last character is one of A, E, I, M, Q, U, Y, 4.
    for (const code of codes) expect('AEIMQUY4').toContain(code.at(-1));
  });
});
