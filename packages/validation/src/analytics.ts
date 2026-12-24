import { z } from 'zod';
import { PageInfo, PageQuery } from './common/pagination.js';
import { IsoDate, Uuid } from './common/primitives.js';

/**
 * Club analytics and exports (M12). Counts only, never personal data; the same for every staff
 * viewer. Days are UTC (Q-58). Ranges are whole days, `to` inclusive, at most 366 days.
 */
const range = {
  from: IsoDate,
  to: IsoDate.meta({ description: 'Inclusive' }),
};
const rangeChecks = <T extends z.ZodType<{ from: string; to: string }>>(schema: T) =>
  schema
    .refine((v) => v.from <= v.to, { message: '`from` must not be after `to`', path: ['from'] })
    .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < 366, { message: 'At most 366 days', path: ['to'] });

export const AnalyticsQuery = rangeChecks(z.object(range));
export type AnalyticsQuery = z.infer<typeof AnalyticsQuery>;

export const ActivityStatsQuery = rangeChecks(PageQuery.extend(range));
export type ActivityStatsQuery = z.infer<typeof ActivityStatsQuery>;

/** A share between 0 and 1, or null when there is nothing to divide by. */
const Rate = z.number().min(0).nullable();

const BookingCounts = z.object({
  requested: z.int().meta({ description: 'Bookings created in the range' }),
  approved: z.int().meta({ description: 'Bookings that reached `approved` in the range' }),
  rejected: z.int(),
  cancelledByExplorer: z.int(),
  cancelledByClub: z.int(),
  cancelledBySystem: z.int().meta({ description: 'Cascades and account deletions' }),
  expired: z.int().meta({ description: 'Pending requests that expired at the session start' }),
});

export const ClubOverview = z
  .object({
    from: IsoDate,
    to: IsoDate,
    bookings: BookingCounts,
    sessions: z.object({
      scheduled: z.int().meta({ description: 'Not cancelled, starting in the range' }),
      cancelled: z.int(),
      seats: z.int().meta({ description: 'Capacity of the sessions not cancelled' }),
      seatsFilled: z.int().meta({ description: 'Approved bookings of those sessions' }),
      fillRate: Rate,
    }),
    attendance: z.object({
      present: z.int(),
      absent: z.int(),
      excused: z.int(),
      rate: Rate.meta({ description: 'present ÷ (present + absent); excused is left out (Q-58)' }),
    }),
    participants: z.object({ unique: z.int(), repeat: z.int().meta({ description: 'With two or more approved bookings in the range' }) }),
    followers: z.object({ total: z.int(), newInRange: z.int() }),
    members: z.int().meta({ description: 'Active members now' }),
    reviews: z.object({ count: z.int(), average: z.number().nullable() }),
    campaignsSent: z.int(),
  })
  .meta({
    id: 'ClubOverview',
    examples: [
      {
        from: '2027-01-01',
        to: '2027-01-31',
        bookings: { requested: 120, approved: 98, rejected: 6, cancelledByExplorer: 9, cancelledByClub: 2, cancelledBySystem: 1, expired: 4 },
        sessions: { scheduled: 24, cancelled: 1, seats: 240, seatsFilled: 180, fillRate: 0.75 },
        attendance: { present: 150, absent: 12, excused: 5, rate: 0.926 },
        participants: { unique: 85, repeat: 40 },
        followers: { total: 410, newInRange: 37 },
        members: 120,
        reviews: { count: 14, average: 4.6 },
        campaignsSent: 3,
      },
    ],
  });
export type ClubOverview = z.infer<typeof ClubOverview>;

export const BookingStats = z
  .object({ from: IsoDate, to: IsoDate, days: z.array(BookingCounts.extend({ date: IsoDate })) })
  .meta({
    id: 'BookingStats',
    examples: [
      {
        from: '2027-01-12',
        to: '2027-01-12',
        days: [{ date: '2027-01-12', requested: 5, approved: 4, rejected: 0, cancelledByExplorer: 1, cancelledByClub: 0, cancelledBySystem: 0, expired: 0 }],
      },
    ],
  });
export type BookingStats = z.infer<typeof BookingStats>;

const ActivityStat = z.object({
  activityId: Uuid,
  title: z.string(),
  status: z.enum(['draft', 'published', 'unpublished', 'archived']),
  sessions: z.int().meta({ description: 'Not cancelled, starting in the range' }),
  seats: z.int(),
  seatsFilled: z.int(),
  fillRate: Rate,
  reviewCount: z.int().meta({ description: 'Active reviews of the activity (all time)' }),
  averageRating: z.number().nullable(),
});

export const ActivityStatsPage = z
  .object({ from: IsoDate, to: IsoDate, data: z.array(ActivityStat), page: PageInfo })
  .meta({
    id: 'ActivityStatsPage',
    examples: [
      {
        from: '2027-01-01',
        to: '2027-01-31',
        data: [
          {
            activityId: '3e5a7c9b-1d2f-4a6b-8c0d-2e4f6a8b0c1d',
            title: 'Beginner bouldering',
            status: 'published',
            sessions: 8,
            seats: 80,
            seatsFilled: 64,
            fillRate: 0.8,
            reviewCount: 9,
            averageRating: 4.7,
          },
        ],
        page: { nextCursor: null, hasMore: false },
      },
    ],
  });
export type ActivityStatsPage = z.infer<typeof ActivityStatsPage>;

/** Counts only: no ages, cities or other demographics (Q-58). */
export const ParticipantStats = z
  .object({
    from: IsoDate,
    to: IsoDate,
    unique: z.int().meta({ description: 'People with an approved booking of a session (not cancelled) in the range' }),
    repeat: z.int().meta({ description: 'Of those, people with two or more' }),
    new: z.int().meta({ description: 'Of those, people whose first approved booking with the club falls in the range' }),
    returning: z.int(),
    attendance: z.object({ present: z.int(), absent: z.int(), excused: z.int(), rate: Rate }),
  })
  .meta({
    id: 'ParticipantStats',
    examples: [{ from: '2027-01-01', to: '2027-01-31', unique: 85, repeat: 40, new: 30, returning: 55, attendance: { present: 150, absent: 12, excused: 5, rate: 0.926 } }],
  });
export type ParticipantStats = z.infer<typeof ParticipantStats>;

/** Unfollows are not recorded (a follow is simply deleted), so there is no loss or net figure (Q-58). */
export const FollowerStats = z
  .object({
    from: IsoDate,
    to: IsoDate,
    total: z.int().meta({ description: 'Followers now' }),
    muted: z.int().meta({ description: 'Followers now who muted the club' }),
    newInRange: z.int(),
    days: z.array(z.object({ date: IsoDate, newFollowers: z.int() })),
  })
  .meta({
    id: 'FollowerStats',
    examples: [{ from: '2027-01-12', to: '2027-01-12', total: 410, muted: 22, newInRange: 3, days: [{ date: '2027-01-12', newFollowers: 3 }] }],
  });
export type FollowerStats = z.infer<typeof FollowerStats>;
