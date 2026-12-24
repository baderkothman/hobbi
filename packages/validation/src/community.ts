import { z } from 'zod';
import { ClubSummary } from './activities.js';
import { paged, PageQuery } from './common/pagination.js';
import { Timestamp, Uuid } from './common/primitives.js';
import { ReportReason, ReportTargetType } from './social.js';
import { PersonSummary } from './social.js';

const EXAMPLE_PERSON = { id: '0b8f9a2e-5c1d-4e3f-8a7b-000000000011', displayName: 'Alex', username: 'alex.explores', avatar: null } as const;
const EXAMPLE_CLUB = { id: '5d2e8c1a-9b7f-4e3d-8c2b-1a0f9e8d7c61', slug: 'boulder-buda', name: 'Boulder Buda', verified: true } as const;
const EXAMPLE_AT = '2027-01-12T10:00:00Z';

/** Q-42 content limits. */
export const POST_BODY_MAX = 5000;
export const POST_MEDIA_MAX = 10;
export const COMMENT_BODY_MAX = 2000;
export const PINS_PER_CLUB = 3;

export const PostVisibility = z.enum(['public', 'followers', 'members']).meta({
  id: 'PostVisibility',
  description: '`followers`: of the author, or of the club when posted as a club. `members`: the community’s active members and staff (needs `communityClubId`).',
});
export type PostVisibility = z.infer<typeof PostVisibility>;

export const ContentStatus = z.enum(['active', 'hidden', 'removed']).meta({ id: 'ContentStatus' });

/** One image or video of a post or story; only approved media has a link (BR-COM-3). */
export const ContentMedia = z
  .object({
    mediaId: Uuid,
    kind: z.enum(['image', 'video']),
    status: z.enum(['pending_moderation', 'approved']).meta({ description: 'Only the author sees media still in moderation' }),
    url: z.string().nullable(),
    urlExpiresAt: Timestamp.nullable(),
  })
  .meta({ id: 'ContentMedia' });
export type ContentMedia = z.infer<typeof ContentMedia>;

// -------------------------------------------------------------------- posts

const EXAMPLE_POST = {
  id: '9a1c3e5f-7b9d-4f1a-8c3e-5f7a9b1c3d5e',
  author: EXAMPLE_PERSON,
  club: null,
  community: EXAMPLE_CLUB,
  body: 'Great session tonight!',
  visibility: 'public',
  status: 'active',
  pinned: false,
  media: [],
  likeCount: 4,
  commentCount: 1,
  viewer: { liked: false, canEdit: false, canDelete: false, canModerate: false },
  createdAt: EXAMPLE_AT,
  editedAt: null,
} as const;

export const PostView = z
  .object({
    id: Uuid,
    author: PersonSummary.nullable().meta({ description: 'The person, for posts made as themselves; null for posts made as a club' }),
    club: ClubSummary.nullable().meta({ description: 'The club, for posts made as a club' }),
    community: ClubSummary.nullable().meta({ description: 'The club community the post is in, if any' }),
    body: z.string(),
    visibility: PostVisibility,
    status: ContentStatus.meta({ description: '`hidden` is shown only to the author and the community’s moderators' }),
    pinned: z.boolean(),
    media: z.array(ContentMedia),
    likeCount: z.int(),
    commentCount: z.int().meta({ description: 'Comments you can see' }),
    viewer: z.object({ liked: z.boolean(), canEdit: z.boolean(), canDelete: z.boolean(), canModerate: z.boolean() }),
    createdAt: Timestamp,
    editedAt: Timestamp.nullable(),
  })
  .meta({ id: 'PostView', examples: [EXAMPLE_POST] });
export type PostView = z.infer<typeof PostView>;

export const PostPage = paged(PostView, 'PostPage', { examples: [{ data: [EXAMPLE_POST], page: { nextCursor: null, hasMore: false } }] });
export type PostPage = z.infer<typeof PostPage>;

export const CreatePostRequest = z
  .strictObject({
    body: z.string().max(POST_BODY_MAX).default('').meta({ description: `Plain text, up to ${POST_BODY_MAX} characters` }),
    visibility: PostVisibility,
    communityClubId: Uuid.optional().meta({ description: 'Post inside this club’s community (an active membership or a staff role)' }),
    actingClubId: Uuid.optional().meta({ description: 'Post as this club (staff with `community.moderate`); the post goes in its community' }),
    mediaIds: z.array(Uuid).max(POST_MEDIA_MAX).default([]).meta({ description: 'Your own `post` uploads, or the acting club’s, in order' }),
  })
  .refine((v) => v.body.trim().length > 0 || v.mediaIds.length > 0, { message: 'A post needs text or media', path: ['body'] })
  .refine((v) => new Set(v.mediaIds).size === v.mediaIds.length, { message: 'Media listed twice', path: ['mediaIds'] })
  .refine((v) => v.visibility !== 'members' || v.communityClubId !== undefined || v.actingClubId !== undefined, {
    message: '`members` needs a community',
    path: ['visibility'],
  })
  .refine((v) => !v.actingClubId || !v.communityClubId || v.actingClubId === v.communityClubId, {
    message: 'A club posts in its own community',
    path: ['communityClubId'],
  })
  .meta({ id: 'CreatePostRequest', examples: [{ body: 'Great session tonight!', visibility: 'public', communityClubId: EXAMPLE_CLUB.id }] });
export type CreatePostRequest = z.infer<typeof CreatePostRequest>;

export const UpdatePostRequest = z
  .strictObject({
    body: z.string().max(POST_BODY_MAX).optional(),
    visibility: PostVisibility.optional(),
  })
  .refine((v) => v.body !== undefined || v.visibility !== undefined, { message: 'Nothing to change' })
  .meta({ id: 'UpdatePostRequest', examples: [{ body: 'Great session tonight! (edited)' }] });
export type UpdatePostRequest = z.infer<typeof UpdatePostRequest>;

// ----------------------------------------------------------------- comments

const EXAMPLE_COMMENT = {
  id: '2b4d6f8a-0c2e-4a4b-9d6f-8a0c2e4b6d8f',
  postId: EXAMPLE_POST.id,
  author: EXAMPLE_PERSON,
  club: null,
  body: 'See you next week!',
  status: 'active',
  viewer: { canDelete: true },
  createdAt: EXAMPLE_AT,
} as const;

export const CommentView = z
  .object({
    id: Uuid,
    postId: Uuid,
    author: PersonSummary.nullable().meta({ description: 'Null for comments made as a club' }),
    club: ClubSummary.nullable(),
    body: z.string(),
    status: ContentStatus,
    viewer: z.object({ canDelete: z.boolean() }),
    createdAt: Timestamp,
  })
  .meta({ id: 'CommentView', examples: [EXAMPLE_COMMENT] });
export type CommentView = z.infer<typeof CommentView>;

export const CommentPage = paged(CommentView, 'CommentPage', { examples: [{ data: [EXAMPLE_COMMENT], page: { nextCursor: null, hasMore: false } }] });
export type CommentPage = z.infer<typeof CommentPage>;

export const CreateCommentRequest = z
  .strictObject({
    body: z
      .string()
      .min(1)
      .max(COMMENT_BODY_MAX)
      .refine((t) => t.trim().length > 0, { message: 'The comment is empty' }),
    actingClubId: Uuid.optional().meta({ description: 'Comment as this club (staff with `community.moderate`)' }),
  })
  .meta({ id: 'CreateCommentRequest', examples: [{ body: 'See you next week!' }] });
export type CreateCommentRequest = z.infer<typeof CreateCommentRequest>;

// ------------------------------------------------------------------ stories

const EXAMPLE_STORY = {
  id: '4d6f8a0c-2e4a-4b6d-8f0a-2c4e6a8b0d2f',
  author: EXAMPLE_PERSON,
  club: null,
  media: { mediaId: '6f8a0c2e-4a6b-4d8f-8a2c-4e6a8b0d2f4a', kind: 'image', status: 'approved', url: 'https://storage.example.com/signed', urlExpiresAt: EXAMPLE_AT },
  caption: 'Summit!',
  expiresAt: '2027-01-13T10:00:00Z',
  createdAt: EXAMPLE_AT,
} as const;

export const StoryView = z
  .object({
    id: Uuid,
    author: PersonSummary.nullable(),
    club: ClubSummary.nullable(),
    media: ContentMedia,
    caption: z.string().nullable(),
    expiresAt: Timestamp,
    createdAt: Timestamp,
  })
  .meta({ id: 'StoryView', examples: [EXAMPLE_STORY] });
export type StoryView = z.infer<typeof StoryView>;

export const StoryPage = paged(StoryView, 'StoryPage', { examples: [{ data: [EXAMPLE_STORY], page: { nextCursor: null, hasMore: false } }] });
export type StoryPage = z.infer<typeof StoryPage>;

export const CreateStoryRequest = z
  .strictObject({
    mediaId: Uuid.meta({ description: 'Your own `story` upload, or the acting club’s; shown once approved (Q-43)' }),
    caption: z.string().trim().max(200).optional(),
    actingClubId: Uuid.optional().meta({ description: 'Publish as this club (staff with `community.moderate`)' }),
  })
  .meta({ id: 'CreateStoryRequest', examples: [{ mediaId: EXAMPLE_STORY.media.mediaId, caption: 'Summit!' }] });
export type CreateStoryRequest = z.infer<typeof CreateStoryRequest>;

// -------------------------------------------------------------- memberships

export const MembershipStatus = z.enum(['pending', 'active', 'rejected', 'withdrawn', 'removed', 'left']).meta({ id: 'MembershipStatus' });

const EXAMPLE_MEMBERSHIP = {
  id: '8a0c2e4a-6b8d-4f0a-9c2e-4a6b8d0f2a4c',
  clubId: EXAMPLE_CLUB.id,
  person: EXAMPLE_PERSON,
  status: 'pending',
  createdAt: EXAMPLE_AT,
  decidedAt: null,
} as const;

export const MembershipView = z
  .object({
    id: Uuid,
    clubId: Uuid,
    person: PersonSummary.nullable().meta({ description: 'Null when the person is no longer visible to you' }),
    status: MembershipStatus,
    createdAt: Timestamp,
    decidedAt: Timestamp.nullable(),
  })
  .meta({ id: 'MembershipView', examples: [EXAMPLE_MEMBERSHIP] });
export type MembershipView = z.infer<typeof MembershipView>;

export const MembershipPage = paged(MembershipView, 'MembershipPage', {
  examples: [{ data: [EXAMPLE_MEMBERSHIP], page: { nextCursor: null, hasMore: false } }],
});
export type MembershipPage = z.infer<typeof MembershipPage>;

// ------------------------------------------------------------- club reports

/** A report as the club sees it: never who filed it (BR-SAF-4). */
const EXAMPLE_CLUB_REPORT = {
  id: '3a5c7e9b-1d3f-4b5c-8e7a-9b1d3f5a7c9e',
  targetType: 'post',
  targetId: EXAMPLE_POST.id,
  reason: 'spam',
  details: null,
  status: 'open',
  resolutionNote: null,
  createdAt: EXAMPLE_AT,
} as const;

export const ClubReportView = z
  .object({
    id: Uuid,
    targetType: ReportTargetType,
    targetId: Uuid,
    reason: ReportReason,
    details: z.string().nullable(),
    status: z.enum(['open', 'escalated', 'dismissed', 'actioned']),
    resolutionNote: z.string().nullable(),
    createdAt: Timestamp,
  })
  .meta({
    id: 'ClubReportView',
    examples: [EXAMPLE_CLUB_REPORT],
  });
export type ClubReportView = z.infer<typeof ClubReportView>;

export const ClubReportPage = paged(ClubReportView, 'ClubReportPage', {
  examples: [{ data: [EXAMPLE_CLUB_REPORT], page: { nextCursor: null, hasMore: false } }],
});
export type ClubReportPage = z.infer<typeof ClubReportPage>;

export const ClubReportsQuery = PageQuery.extend({
  status: z.enum(['open', 'escalated', 'dismissed', 'actioned']).default('open'),
});
export type ClubReportsQuery = z.infer<typeof ClubReportsQuery>;

export const ResolveClubReportRequest = z
  .strictObject({
    action: z.enum(['hide', 'dismiss']).meta({ description: '`hide` hides the post, comment or story; `dismiss` closes the report' }),
    note: z.string().trim().min(3).max(1000).optional(),
  })
  .meta({ id: 'ResolveClubReportRequest', examples: [{ action: 'hide', note: 'Off-topic advertising.' }] });
export type ResolveClubReportRequest = z.infer<typeof ResolveClubReportRequest>;

export const EscalateReportRequest = z
  .strictObject({ note: z.string().trim().min(3).max(1000).optional() })
  .meta({ id: 'EscalateReportRequest', examples: [{ note: 'Possible threat; needs the Hobbi team.' }] });
export type EscalateReportRequest = z.infer<typeof EscalateReportRequest>;
