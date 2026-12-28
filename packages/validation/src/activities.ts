import { z } from 'zod';
import { GeoPoint } from './accounts.js';
import { CategoryView } from './categories.js';
import { ClubImage, ClubView, LocationView } from './clubs.js';
import { paged, PageQuery } from './common/pagination.js';
import { IsoDate, Timestamp, Uuid } from './common/primitives.js';

// ------------------------------------------------------------------ shared

export const ActivityStatus = z.enum(['draft', 'published', 'unpublished', 'archived']).meta({ id: 'ActivityStatus' });
export const ActivitySessionStatus = z.enum(['scheduled', 'cancelled', 'completed']).meta({ id: 'ActivitySessionStatus' });
export const SeriesStatus = z.enum(['active', 'ended']).meta({ id: 'SeriesStatus' });

/** Informational only: payment happens directly with the club (BR-ACT-10). */
export const Money = z
  .object({
    amountMinor: z.int().min(0).max(100_000_000).meta({ description: 'Minor units (cents); 0 = free' }),
    currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'ISO 4217 code'),
  })
  .meta({ id: 'Money', examples: [{ amountMinor: 3500, currency: 'HUF' }] });
export type Money = z.infer<typeof Money>;

/** IANA zone name; the server checks it exists (BR-ACT-5). */
export const TimeZoneName = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/, 'An IANA time zone such as Europe/Budapest')
  .meta({ examples: ['Europe/Budapest'] });

export const LocalTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM, 24-hour').meta({ examples: ['18:30'] });

const Capacity = z.int().min(1).max(10_000);

// -------------------------------------------------------------- activities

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
const EXAMPLE_CATEGORY = { id: '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b02', slug: 'outdoors', name: 'Outdoors & Adventure', parentId: null, sortOrder: 20 } as const;
const EXAMPLE_CLUB_REF = { id: '5d2e8c1a-9b7f-4e3d-8c2b-1a0f9e8d7c61', slug: 'budapest-climbing', name: 'Budapest Climbing Collective', verified: true } as const;

export const CreateActivityRequest = z
  .strictObject({
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().max(5000).optional(),
    categoryId: Uuid,
    locationId: Uuid.optional().meta({ description: "One of the club's active locations" }),
    price: Money.optional(),
    defaultCapacity: Capacity.optional(),
    coverMediaId: Uuid.optional().meta({ description: 'Club media with purpose `activity_cover`' }),
  })
  .meta({
    id: 'CreateActivityRequest',
    examples: [{ title: 'Beginner bouldering', categoryId: EXAMPLE_CATEGORY.id, locationId: EXAMPLE_LOCATION.id, price: { amountMinor: 3500, currency: 'HUF' }, defaultCapacity: 12 }],
  });
export type CreateActivityRequest = z.infer<typeof CreateActivityRequest>;

export const UpdateActivityRequest = z
  .strictObject({
    title: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    categoryId: Uuid.optional(),
    locationId: Uuid.nullable().optional(),
    price: Money.nullable().optional(),
    defaultCapacity: Capacity.nullable().optional(),
    coverMediaId: Uuid.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to change' })
  .meta({ id: 'UpdateActivityRequest', examples: [{ description: 'All gear provided.', defaultCapacity: 14 }] });
export type UpdateActivityRequest = z.infer<typeof UpdateActivityRequest>;

export const ClubSummary = z
  .object({ id: Uuid, slug: z.string(), name: z.string(), verified: z.boolean() })
  .meta({ id: 'ClubSummary', examples: [EXAMPLE_CLUB_REF] });

const EXAMPLE_ACTIVITY = {
  id: '3e5a7c9b-1d2f-4a6b-8c0d-2e4f6a8b0c1d',
  club: EXAMPLE_CLUB_REF,
  category: EXAMPLE_CATEGORY,
  title: 'Beginner bouldering',
  description: 'Learn the basics on our easiest walls. All gear provided.',
  status: 'published',
  location: EXAMPLE_LOCATION,
  price: { amountMinor: 3500, currency: 'HUF' },
  defaultCapacity: 12,
  cover: null,
  publishedAt: '2027-01-08T10:00:00Z',
  createdAt: '2027-01-07T10:00:00Z',
  updatedAt: '2027-01-08T10:00:00Z',
  management: null,
} as const;

export const ActivityView = z
  .object({
    id: Uuid,
    club: ClubSummary,
    category: CategoryView,
    title: z.string(),
    description: z.string().nullable(),
    status: ActivityStatus,
    location: LocationView.nullable(),
    price: Money.nullable(),
    defaultCapacity: z.int().nullable(),
    cover: ClubImage.nullable(),
    publishedAt: Timestamp.nullable(),
    createdAt: Timestamp,
    updatedAt: Timestamp,
    management: z
      .object({ unpublishedByAdmin: z.boolean() })
      .nullable()
      .meta({ description: 'Present for club staff with `activities.manage` only' }),
  })
  .meta({ id: 'ActivityView', examples: [EXAMPLE_ACTIVITY] });
export type ActivityView = z.infer<typeof ActivityView>;

export const ActivityPage = paged(ActivityView, 'ActivityPage', {
  examples: [{ data: [EXAMPLE_ACTIVITY], page: { nextCursor: null, hasMore: false } }],
});
export type ActivityPage = z.infer<typeof ActivityPage>;

export const ClubActivitiesQuery = PageQuery.extend({
  status: ActivityStatus.optional().meta({ description: 'Staff with `activities.manage` only; others always see published activities' }),
});
export type ClubActivitiesQuery = z.infer<typeof ClubActivitiesQuery>;

// ----------------------------------------------------------------- sessions

const EXAMPLE_SESSION = {
  id: '8c1e3a5b-7d9f-4b2c-8e4a-6c8e0a2b4d6f',
  activityId: EXAMPLE_ACTIVITY.id,
  seriesId: null,
  startsAt: '2027-01-20T17:30:00Z',
  endsAt: '2027-01-20T19:00:00Z',
  timezone: 'Europe/Budapest',
  location: EXAMPLE_LOCATION,
  capacity: 12,
  availableSeats: 12,
  status: 'scheduled',
  cancelledReason: null,
} as const;

export const ActivitySessionView = z
  .object({
    id: Uuid,
    activityId: Uuid,
    seriesId: Uuid.nullable(),
    startsAt: Timestamp,
    endsAt: Timestamp,
    timezone: z.string().meta({ description: 'IANA zone of the venue, for displaying local time' }),
    location: LocationView.nullable().meta({ description: "The session's own location, else the activity's" }),
    capacity: z.int(),
    availableSeats: z.int(),
    status: ActivitySessionStatus,
    cancelledReason: z.string().nullable(),
  })
  .meta({ id: 'ActivitySessionView', examples: [EXAMPLE_SESSION] });
export type ActivitySessionView = z.infer<typeof ActivitySessionView>;

export const ActivitySessionPage = paged(ActivitySessionView, 'ActivitySessionPage', {
  examples: [{ data: [EXAMPLE_SESSION], page: { nextCursor: null, hasMore: false } }],
});
export type ActivitySessionPage = z.infer<typeof ActivitySessionPage>;

export const ActivitySessionsQuery = PageQuery.extend({
  from: Timestamp.optional().meta({ description: 'Default: now. Staff may look back.' }),
  to: Timestamp.optional(),
  status: ActivitySessionStatus.optional().meta({ description: 'Staff only; others always see scheduled sessions' }),
});
export type ActivitySessionsQuery = z.infer<typeof ActivitySessionsQuery>;

const EXAMPLE_CLUB_SESSION = {
  ...EXAMPLE_SESSION,
  activity: { id: EXAMPLE_SESSION.activityId, title: 'Beginner bouldering', status: 'published' },
  counts: { pending: 2, approved: 9, checkedIn: 4, waitlist: 1 },
} as const;

/** A club's sessions across all its activities, for a date range (UI-UX plan P3.1: Today, calendar). */
export const ClubSessionsQuery = PageQuery.extend({
  from: Timestamp.meta({ description: 'Sessions starting at or after this' }),
  to: Timestamp.meta({ description: 'Sessions starting before this; at most 31 days after `from`' }),
  status: ActivitySessionStatus.optional(),
}).superRefine((v, ctx) => {
  const span = Date.parse(v.to) - Date.parse(v.from);
  if (!(span > 0)) ctx.addIssue({ code: 'custom', path: ['to'], message: '`to` must be after `from`' });
  else if (span > 31 * 24 * 3_600_000) ctx.addIssue({ code: 'custom', path: ['to'], message: 'At most 31 days' });
});
export type ClubSessionsQuery = z.infer<typeof ClubSessionsQuery>;

export const ClubSessionView = z
  .object({
    ...ActivitySessionView.shape,
    activity: z.object({ id: Uuid, title: z.string(), status: ActivityStatus }),
    counts: z
      .object({
        pending: z.int().meta({ description: 'Requests waiting for a decision' }),
        approved: z.int(),
        checkedIn: z.int().meta({ description: 'Approved bookings recorded present' }),
        waitlist: z.int().meta({ description: 'Waiting or holding an offer' }),
      })
      .meta({ description: 'Live counts for the day-of view' }),
  })
  .meta({ id: 'ClubSessionView', examples: [EXAMPLE_CLUB_SESSION] });
export type ClubSessionView = z.infer<typeof ClubSessionView>;

export const ClubSessionPage = paged(ClubSessionView, 'ClubSessionPage', {
  examples: [{ data: [EXAMPLE_CLUB_SESSION], page: { nextCursor: null, hasMore: false } }],
});
export type ClubSessionPage = z.infer<typeof ClubSessionPage>;

export const CreateSessionRequest = z
  .strictObject({
    startsAt: Timestamp,
    endsAt: Timestamp,
    timezone: TimeZoneName,
    capacity: Capacity.optional().meta({ description: "Default: the activity's default capacity" }),
    locationId: Uuid.optional().meta({ description: "Overrides the activity's location" }),
  })
  .refine((v) => v.endsAt > v.startsAt, { path: ['endsAt'], message: 'Must be after startsAt' })
  .meta({ id: 'CreateSessionRequest', examples: [{ startsAt: '2027-01-20T17:30:00Z', endsAt: '2027-01-20T19:00:00Z', timezone: 'Europe/Budapest', capacity: 12 }] });
export type CreateSessionRequest = z.infer<typeof CreateSessionRequest>;

export const UpdateSessionRequest = z
  .strictObject({
    startsAt: Timestamp.optional(),
    endsAt: Timestamp.optional(),
    timezone: TimeZoneName.optional(),
    capacity: Capacity.optional(),
    locationId: Uuid.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to change' })
  .meta({ id: 'UpdateSessionRequest', examples: [{ capacity: 16 }] });
export type UpdateSessionRequest = z.infer<typeof UpdateSessionRequest>;

export const CancelSessionRequest = z
  .strictObject({ reason: z.string().trim().min(3).max(500) })
  .meta({ id: 'CancelSessionRequest', examples: [{ reason: 'The wall is closed for maintenance.' }] });
export type CancelSessionRequest = z.infer<typeof CancelSessionRequest>;

// ------------------------------------------------------------------- series

const Weekdays = z
  .array(z.int().min(1).max(7))
  .max(7)
  .refine((list) => new Set(list).size === list.length, { message: 'Each weekday once' })
  .meta({ description: 'ISO weekdays: 1 = Monday … 7 = Sunday' });

const SeriesFields = {
  localStartTime: LocalTime,
  durationMinutes: z.int().min(15).max(1440),
  capacity: Capacity.optional(),
  locationId: Uuid.optional(),
};

export const CreateSeriesRequest = z
  .strictObject({
    frequency: z.enum(['daily', 'weekly']),
    interval: z.int().min(1).max(4).default(1).meta({ description: 'Every n days or weeks' }),
    byWeekday: Weekdays.optional(),
    startsOn: IsoDate,
    endsOn: IsoDate.optional().meta({ description: 'Inclusive; at most one year after startsOn. Open-ended when omitted.' }),
    timezone: TimeZoneName,
    ...SeriesFields,
  })
  .superRefine((v, ctx) => {
    if (v.frequency === 'weekly' && !v.byWeekday?.length) {
      ctx.addIssue({ code: 'custom', path: ['byWeekday'], message: 'Required for weekly series' });
    }
    if (v.frequency === 'daily' && v.byWeekday?.length) {
      ctx.addIssue({ code: 'custom', path: ['byWeekday'], message: 'Only for weekly series' });
    }
    if (v.endsOn && v.endsOn < v.startsOn) ctx.addIssue({ code: 'custom', path: ['endsOn'], message: 'Must not be before startsOn' });
    if (v.endsOn && Date.parse(v.endsOn) - Date.parse(v.startsOn) > 366 * 86_400_000) {
      ctx.addIssue({ code: 'custom', path: ['endsOn'], message: 'At most one year after startsOn' });
    }
  })
  .meta({
    id: 'CreateSeriesRequest',
    examples: [{ frequency: 'weekly', interval: 1, byWeekday: [2, 4], startsOn: '2027-01-19', localStartTime: '18:30', durationMinutes: 90, timezone: 'Europe/Budapest', capacity: 12 }],
  });
export type CreateSeriesRequest = z.infer<typeof CreateSeriesRequest>;

export const UpdateSeriesRequest = z
  .strictObject({
    byWeekday: Weekdays.min(1).optional(),
    endsOn: IsoDate.nullable().optional(),
    localStartTime: LocalTime.optional(),
    durationMinutes: z.int().min(15).max(1440).optional(),
    capacity: Capacity.nullable().optional(),
    locationId: Uuid.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to change' })
  .meta({ id: 'UpdateSeriesRequest', examples: [{ localStartTime: '19:00' }] });
export type UpdateSeriesRequest = z.infer<typeof UpdateSeriesRequest>;

const EXAMPLE_SERIES = {
  id: '1a3c5e7b-9d2f-4b4c-8e6a-0c2e4a6b8d0f',
  activityId: EXAMPLE_ACTIVITY.id,
  frequency: 'weekly',
  interval: 1,
  byWeekday: [2, 4],
  startsOn: '2027-01-19',
  endsOn: null,
  localStartTime: '18:30',
  durationMinutes: 90,
  timezone: 'Europe/Budapest',
  capacity: 12,
  locationId: null,
  status: 'active',
  generatedUntil: '2027-04-19',
  createdAt: '2027-01-08T10:00:00Z',
} as const;

export const SeriesView = z
  .object({
    id: Uuid,
    activityId: Uuid,
    frequency: z.enum(['daily', 'weekly']),
    interval: z.int(),
    byWeekday: z.array(z.int()),
    startsOn: IsoDate,
    endsOn: IsoDate.nullable(),
    localStartTime: z.string(),
    durationMinutes: z.int(),
    timezone: z.string(),
    capacity: z.int().nullable(),
    locationId: Uuid.nullable(),
    status: SeriesStatus,
    generatedUntil: IsoDate.nullable().meta({ description: 'Sessions exist up to this local date (rolling 90-day horizon)' }),
    createdAt: Timestamp,
  })
  .meta({ id: 'SeriesView', examples: [EXAMPLE_SERIES] });
export type SeriesView = z.infer<typeof SeriesView>;

export const SeriesList = z.object({ data: z.array(SeriesView) }).meta({ id: 'SeriesList', examples: [{ data: [EXAMPLE_SERIES] }] });
export type SeriesList = z.infer<typeof SeriesList>;

// ---------------------------------------------------------------- discovery

const EXAMPLE_SUMMARY = {
  id: EXAMPLE_ACTIVITY.id,
  title: 'Beginner bouldering',
  category: EXAMPLE_CATEGORY,
  club: EXAMPLE_CLUB_REF,
  price: { amountMinor: 3500, currency: 'HUF' },
  cover: null,
  location: { city: 'Budapest', countryCode: 'HU', location: { lat: 47.5136, lng: 19.0574 } },
  nextSession: { id: EXAMPLE_SESSION.id, startsAt: EXAMPLE_SESSION.startsAt, endsAt: EXAMPLE_SESSION.endsAt, timezone: 'Europe/Budapest', availableSeats: 12 },
  distanceKm: 2.4,
} as const;

export const ActivitySummary = z
  .object({
    id: Uuid,
    title: z.string(),
    category: CategoryView,
    club: ClubSummary,
    price: Money.nullable(),
    cover: ClubImage.nullable(),
    location: z.object({ city: z.string(), countryCode: z.string(), location: GeoPoint }).nullable(),
    nextSession: z.object({ id: Uuid, startsAt: Timestamp, endsAt: Timestamp, timezone: z.string(), availableSeats: z.int() }),
    distanceKm: z.number().nullable().meta({ description: 'When searching near a point' }),
  })
  .meta({ id: 'ActivitySummary', examples: [EXAMPLE_SUMMARY] });
export type ActivitySummary = z.infer<typeof ActivitySummary>;

export const ActivitySearchPage = paged(ActivitySummary, 'ActivitySearchPage', {
  examples: [{ data: [EXAMPLE_SUMMARY], page: { nextCursor: null, hasMore: false } }],
});
export type ActivitySearchPage = z.infer<typeof ActivitySearchPage>;

export const RecommendationList = z
  .object({ data: z.array(ActivitySummary) })
  .meta({ id: 'RecommendationList', examples: [{ data: [EXAMPLE_SUMMARY] }] });
export type RecommendationList = z.infer<typeof RecommendationList>;

/** `?x=a` gives a string and `?x=a&x=b` an array: normalise to an array. */
const repeatable = <T extends z.ZodType>(item: T) =>
  z.preprocess((value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]), z.array(item).max(10));

const SearchText = z.string().trim().min(2).max(100);
const Near = {
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radiusKm: z.coerce.number().min(1).max(100).optional().meta({ description: 'Default 25 when lat/lng are given' }),
};
function nearTogether(v: { lat?: number; lng?: number; radiusKm?: number }, ctx: z.RefinementCtx) {
  if ((v.lat === undefined) !== (v.lng === undefined) || (v.radiusKm !== undefined && v.lat === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['lat'], message: 'lat, lng (and optionally radiusKm) go together' });
  }
}

export const ActivitySearchQuery = PageQuery.extend({
  q: SearchText.optional().meta({ description: 'Words in the title or description (prefix match)' }),
  categoryId: repeatable(Uuid).optional(),
  ...Near,
  from: Timestamp.optional().meta({ description: 'Sessions starting at or after this (default: now)' }),
  to: Timestamp.optional().meta({ description: 'Sessions starting before this' }),
  priceMax: z.coerce.number().int().min(0).optional().meta({ description: 'Minor units; requires `currency`' }),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
  free: z.stringbool().optional(),
  hasAvailability: z.stringbool().optional().meta({ description: 'Only sessions with free seats' }),
  clubId: Uuid.optional(),
  sort: z.enum(['soonest', 'distance']).default('soonest').meta({ description: '`distance` requires lat/lng' }),
}).superRefine((v, ctx) => {
  nearTogether(v, ctx);
  if (v.priceMax !== undefined && !v.currency) ctx.addIssue({ code: 'custom', path: ['currency'], message: 'Required with priceMax' });
  if (v.sort === 'distance' && v.lat === undefined) ctx.addIssue({ code: 'custom', path: ['sort'], message: 'distance needs lat/lng' });
  if (v.from && v.to && v.to <= v.from) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Must be after from' });
});
export type ActivitySearchQuery = z.infer<typeof ActivitySearchQuery>;

export const RecommendationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type RecommendationQuery = z.infer<typeof RecommendationQuery>;

export const ClubSearchQuery = PageQuery.extend({
  q: SearchText.optional(),
  categoryId: repeatable(Uuid).optional().meta({ description: 'Clubs with published activities in these categories' }),
  ...Near,
  verifiedOnly: z.stringbool().optional(),
}).superRefine(nearTogether);
export type ClubSearchQuery = z.infer<typeof ClubSearchQuery>;

export const ClubSearchPage = paged(ClubView, 'ClubSearchPage', {
  examples: [
    {
      data: [
        {
          ...EXAMPLE_CLUB_REF,
          description: 'Indoor and outdoor climbing for all levels.',
          contactEmail: null,
          contactPhone: null,
          website: null,
          logo: null,
          cover: null,
          createdAt: '2027-01-05T09:00:00Z',
          viewer: null,
        },
      ],
      page: { nextCursor: null, hasMore: false },
    },
  ],
});
export type ClubSearchPage = z.infer<typeof ClubSearchPage>;
