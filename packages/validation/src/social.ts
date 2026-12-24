import { z } from 'zod';
import { ClubSummary } from './activities.js';
import { ClubImage } from './clubs.js';
import { paged, PageQuery } from './common/pagination.js';
import { Timestamp, Uuid } from './common/primitives.js';

// ------------------------------------------------------------------- people

const EXAMPLE_PERSON = {
  id: '0b8f9a2e-5c1d-4e3f-8a7b-000000000011',
  displayName: 'Alex',
  username: 'alex.explores',
  avatar: null,
} as const;

/** The public face of an explorer (Q-13). Never their city, location, date of birth, phone or email. */
export const PersonSummary = z
  .object({
    id: Uuid,
    displayName: z.string(),
    username: z.string().nullable(),
    avatar: ClubImage.nullable().meta({ description: 'Approved avatar only' }),
  })
  .meta({ id: 'PersonSummary', examples: [EXAMPLE_PERSON] });
export type PersonSummary = z.infer<typeof PersonSummary>;

export const PersonView = PersonSummary.extend({
  bio: z.string().nullable(),
  followerCount: z.int(),
  followingCount: z.int(),
  viewer: z
    .object({
      following: z.boolean().meta({ description: 'The caller follows this person' }),
      followsYou: z.boolean().meta({ description: 'This person follows the caller' }),
      self: z.boolean(),
    })
    .meta({ description: 'The relationship to the caller' }),
}).meta({
  id: 'PersonView',
  examples: [{ ...EXAMPLE_PERSON, bio: 'Climbing and choirs.', followerCount: 12, followingCount: 30, viewer: { following: true, followsYou: false, self: false } }],
});
export type PersonView = z.infer<typeof PersonView>;

export const PersonPage = paged(PersonSummary, 'PersonPage', { examples: [{ data: [EXAMPLE_PERSON], page: { nextCursor: null, hasMore: false } }] });
export type PersonPage = z.infer<typeof PersonPage>;

export const PeopleSearchQuery = PageQuery.extend({
  q: z.string().trim().min(2).max(100).meta({ description: 'Words of the display name or username (prefix match)' }),
});
export type PeopleSearchQuery = z.infer<typeof PeopleSearchQuery>;

// ------------------------------------------------------------------ follows

export const ClubFollowView = z
  .object({ clubId: Uuid, muted: z.boolean(), followedAt: Timestamp })
  .meta({ id: 'ClubFollowView', examples: [{ clubId: '5d2e8c1a-9b7f-4e3d-8c2b-1a0f9e8d7c61', muted: false, followedAt: '2027-01-10T08:00:00Z' }] });
export type ClubFollowView = z.infer<typeof ClubFollowView>;

export const UpdateClubFollowRequest = z
  .strictObject({ muted: z.boolean() })
  .meta({ id: 'UpdateClubFollowRequest', examples: [{ muted: true }] });
export type UpdateClubFollowRequest = z.infer<typeof UpdateClubFollowRequest>;

const EXAMPLE_FOLLOWING_PERSON = { type: 'person', person: EXAMPLE_PERSON, club: null, followedAt: '2027-01-10T08:00:00Z' } as const;

/** One followed person or club; `club` items carry `muted` only on the caller's own list. */
export const FollowingItem = z
  .object({
    type: z.enum(['person', 'club']),
    person: PersonSummary.nullable(),
    club: ClubSummary.extend({ muted: z.boolean().nullable().meta({ description: 'Only on your own list' }) }).nullable(),
    followedAt: Timestamp,
  })
  .meta({ id: 'FollowingItem', examples: [EXAMPLE_FOLLOWING_PERSON] });
export type FollowingItem = z.infer<typeof FollowingItem>;

export const FollowingPage = paged(FollowingItem, 'FollowingPage', {
  examples: [{ data: [EXAMPLE_FOLLOWING_PERSON], page: { nextCursor: null, hasMore: false } }],
});
export type FollowingPage = z.infer<typeof FollowingPage>;

export const FollowingQuery = PageQuery.extend({
  type: z.enum(['person', 'club']).default('person'),
});
export type FollowingQuery = z.infer<typeof FollowingQuery>;

// ------------------------------------------------------------------ reports

/** BR-SAF-2. Messages exist from M8; posts, comments and stories from M9; reviews from M10. */
export const ReportTargetType = z
  .enum(['user', 'post', 'comment', 'story', 'message', 'club', 'activity', 'review', 'media'])
  .meta({ id: 'ReportTargetType' });
export type ReportTargetType = z.infer<typeof ReportTargetType>;

/** Q-33 (decided list). */
export const ReportReason = z
  .enum(['spam', 'harassment', 'hate', 'violence', 'sexual_content', 'scam', 'impersonation', 'other'])
  .meta({ id: 'ReportReason' });
export type ReportReason = z.infer<typeof ReportReason>;

export const CreateReportRequest = z
  .strictObject({
    targetType: ReportTargetType,
    targetId: Uuid,
    reason: ReportReason,
    details: z.string().trim().max(1000).optional().meta({ description: 'What happened; required when the reason is `other`' }),
  })
  .refine((v) => v.reason !== 'other' || Boolean(v.details), { path: ['details'], message: 'Describe the problem when the reason is other' })
  .meta({ id: 'CreateReportRequest', examples: [{ targetType: 'user', targetId: '0b8f9a2e-5c1d-4e3f-8a7b-000000000013', reason: 'harassment', details: 'Repeated rude messages.' }] });
export type CreateReportRequest = z.infer<typeof CreateReportRequest>;

/** What the reporter sees: never who handles it (BR-SAF-4 works both ways). */
export const ReportReceipt = z
  .object({ id: Uuid, targetType: ReportTargetType, targetId: Uuid, reason: ReportReason, status: z.enum(['open', 'escalated', 'dismissed', 'actioned']), createdAt: Timestamp })
  .meta({
    id: 'ReportReceipt',
    examples: [
      {
        id: '3a5c7e9b-1d3f-4b5c-8e7a-9b1d3f5a7c9e',
        targetType: 'user',
        targetId: '0b8f9a2e-5c1d-4e3f-8a7b-000000000013',
        reason: 'harassment',
        status: 'escalated',
        createdAt: '2027-01-12T10:00:00Z',
      },
    ],
  });
export type ReportReceipt = z.infer<typeof ReportReceipt>;

// ------------------------------------------------------------------- blocks

export const BlockedPerson = z
  .object({ id: Uuid, displayName: z.string(), username: z.string().nullable(), blockedAt: Timestamp })
  .meta({ id: 'BlockedPerson', examples: [{ id: '0b8f9a2e-5c1d-4e3f-8a7b-000000000013', displayName: 'Chris', username: null, blockedAt: '2027-01-12T10:00:00Z' }] });
export type BlockedPerson = z.infer<typeof BlockedPerson>;

export const BlockedPage = paged(BlockedPerson, 'BlockedPage', {
  examples: [{ data: [{ id: '0b8f9a2e-5c1d-4e3f-8a7b-000000000013', displayName: 'Chris', username: null, blockedAt: '2027-01-12T10:00:00Z' }], page: { nextCursor: null, hasMore: false } }],
});
export type BlockedPage = z.infer<typeof BlockedPage>;
