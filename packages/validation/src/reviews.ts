import { z } from 'zod';
import { ClubSummary } from './activities.js';
import { paged, PageInfo } from './common/pagination.js';
import { Timestamp, Uuid } from './common/primitives.js';
import { PersonSummary } from './social.js';

const EXAMPLE_AT = '2027-01-20T19:30:00Z';
const EXAMPLE_CLUB = { id: '5d2e8c1a-9b7f-4e3d-8c2b-1a0f9e8d7c61', slug: 'boulder-buda', name: 'Boulder Buda', verified: true } as const;

/** BR-REV-2: 1 to 5 stars and up to 2000 characters. */
export const CreateReviewRequest = z
  .strictObject({
    rating: z.int().min(1).max(5),
    body: z.string().trim().max(2000).optional().meta({ description: 'Optional text, up to 2000 characters' }),
  })
  .meta({ id: 'CreateReviewRequest', examples: [{ rating: 5, body: 'Friendly coaches and clean walls.' }] });
export type CreateReviewRequest = z.infer<typeof CreateReviewRequest>;

export const UpsertReplyRequest = z
  .strictObject({
    body: z
      .string()
      .min(1)
      .max(2000)
      .refine((t) => t.trim().length > 0, { message: 'The reply is empty' }),
  })
  .meta({ id: 'UpsertReplyRequest', examples: [{ body: 'Thank you, see you next week!' }] });
export type UpsertReplyRequest = z.infer<typeof UpsertReplyRequest>;

/** The club's one reply. It names the club, never which staff member wrote it. */
export const ReviewReply = z
  .object({ body: z.string(), createdAt: Timestamp, editedAt: Timestamp.nullable() })
  .meta({ id: 'ReviewReply' });

const EXAMPLE_REVIEW = {
  id: '1c3e5a7b-9d1f-4b3c-8e5a-7b9d1f3c5e7a',
  club: EXAMPLE_CLUB,
  activity: { id: '3e5a7c9b-1d2f-4a6b-8c0d-2e4f6a8b0c1d', title: 'Beginner bouldering' },
  sessionStartsAt: '2027-01-20T17:00:00Z',
  author: { id: '0b8f9a2e-5c1d-4e3f-8a7b-000000000011', displayName: 'Alex', username: 'alex.explores', avatar: null },
  rating: 5,
  body: 'Friendly coaches and clean walls.',
  status: 'active',
  reply: { body: 'Thank you, see you next week!', createdAt: '2027-01-21T09:00:00Z', editedAt: null },
  createdAt: EXAMPLE_AT,
} as const;

export const ReviewView = z
  .object({
    id: Uuid,
    club: ClubSummary,
    activity: z.object({ id: Uuid, title: z.string() }),
    sessionStartsAt: Timestamp,
    author: PersonSummary.nullable().meta({ description: 'Null when the author deleted their account: show “Deleted user” (Q-09)' }),
    rating: z.int().min(1).max(5),
    body: z.string().nullable().meta({ description: 'Null when there is no text, or the review was removed' }),
    status: z.enum(['active', 'hidden', 'removed']).meta({ description: 'Others only ever see `active`; your own list shows removed reviews too' }),
    reply: ReviewReply.nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'ReviewView', examples: [EXAMPLE_REVIEW] });
export type ReviewView = z.infer<typeof ReviewView>;

export const ReviewPage = paged(ReviewView, 'ReviewPage', { examples: [{ data: [EXAMPLE_REVIEW], page: { nextCursor: null, hasMore: false } }] });
export type ReviewPage = z.infer<typeof ReviewPage>;

/** BR-REV-3: from active reviews whose authors are not suspended; the same for every viewer (Q-49). */
export const RatingSummary = z
  .object({
    average: z.number().nullable().meta({ description: 'Rounded to one decimal; null without reviews' }),
    count: z.int(),
    distribution: z.object({ 1: z.int(), 2: z.int(), 3: z.int(), 4: z.int(), 5: z.int() }),
  })
  .meta({ id: 'RatingSummary' });
export type RatingSummary = z.infer<typeof RatingSummary>;

export const ClubReviewPage = z
  .object({ data: z.array(ReviewView), page: PageInfo, summary: RatingSummary })
  .meta({
    id: 'ClubReviewPage',
    examples: [
      {
        data: [EXAMPLE_REVIEW],
        page: { nextCursor: null, hasMore: false },
        summary: { average: 4.6, count: 23, distribution: { 1: 0, 2: 1, 3: 1, 4: 5, 5: 16 } },
      },
    ],
  });
export type ClubReviewPage = z.infer<typeof ClubReviewPage>;
