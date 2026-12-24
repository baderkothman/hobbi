/**
 * Wall-clock time in IANA time zones, using only `Intl` (Node 24 has no `Temporal`).
 *
 * Policies for daylight-saving transitions (documented in BUSINESS_RULES, BR-ACT-5):
 * - a local time that does not exist (clocks spring forward) is shifted forward by the gap;
 * - a local time that occurs twice (clocks fall back) resolves to its first occurrence.
 */

const MINUTE = 60_000;
const DAY = 86_400_000;
const formatters = new Map<string, Intl.DateTimeFormat>();

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** The wall clock in `timeZone` at the UTC instant `utcMs`, expressed as if it were UTC. */
function wallClockMs(utcMs: number, timeZone: string): number {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]));
  return Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!);
}

/** UTC offset of `timeZone` at `utcMs`, in ms (local − UTC). */
export function offsetAt(utcMs: number, timeZone: string): number {
  return Math.round((wallClockMs(utcMs, timeZone) - Math.floor(utcMs / 1000) * 1000) / MINUTE) * MINUTE;
}

/** `YYYY-MM-DD` + `HH:MM` in `timeZone` → the UTC instant, with the DST policies above. */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  const before = offsetAt(wall - DAY, timeZone);
  const after = offsetAt(wall + DAY, timeZone);
  const candidates = [...new Set([wall - before, wall - after])].sort((a, b) => a - b);
  const valid = candidates.filter((utc) => utc + offsetAt(utc, timeZone) === wall);
  if (valid.length > 0) return new Date(valid[0]!); // overlap: the first occurrence
  return new Date(wall - before); // gap: shifted forward by the gap length
}

/** The local calendar date (`YYYY-MM-DD`) in `timeZone` at `instant`. */
export function localDate(instant: Date, timeZone: string): string {
  return new Date(wallClockMs(instant.getTime(), timeZone)).toISOString().slice(0, 10);
}

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY;
const dateOf = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
/** ISO weekday: Monday 1 … Sunday 7. */
export const isoWeekday = (date: string) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

export interface Recurrence {
  frequency: 'daily' | 'weekly';
  /** Every n days or weeks. */
  interval: number;
  /** ISO weekdays (1 = Monday) for weekly recurrences. */
  byWeekday: number[];
  startsOn: string;
  endsOn: string | null;
  localStartTime: string;
  durationMinutes: number;
  timeZone: string;
}

export interface Occurrence {
  /** The local calendar date the rule produced (stable even when a DST gap shifts the time). */
  date: string;
  startsAt: Date;
  endsAt: Date;
}

export const MAX_OCCURRENCES = 500;

/** Occurrences starting in `[from, to)`, in order, capped at `MAX_OCCURRENCES`. Pure: no clock access. */
export function expandRecurrence(rule: Recurrence, from: Date, to: Date): Occurrence[] {
  const out: Occurrence[] = [];
  const firstDay = Math.max(dayNumber(rule.startsOn), dayNumber(localDate(from, rule.timeZone)) - 1);
  let lastDay = dayNumber(localDate(to, rule.timeZone)) + 1;
  if (rule.endsOn) lastDay = Math.min(lastDay, dayNumber(rule.endsOn));
  const start = dayNumber(rule.startsOn);
  const weekOrigin = start - (isoWeekday(rule.startsOn) - 1); // Monday of the first week
  for (let day = firstDay; day <= lastDay && out.length < MAX_OCCURRENCES; day++) {
    const date = dateOf(day);
    const matches =
      rule.frequency === 'daily'
        ? (day - start) % rule.interval === 0
        : Math.floor((day - weekOrigin) / 7) % rule.interval === 0 && rule.byWeekday.includes(isoWeekday(date));
    if (!matches) continue;
    const startsAt = zonedToUtc(date, rule.localStartTime, rule.timeZone);
    if (startsAt < from || startsAt >= to) continue;
    out.push({ date, startsAt, endsAt: new Date(startsAt.getTime() + rule.durationMinutes * MINUTE) });
  }
  return out;
}
