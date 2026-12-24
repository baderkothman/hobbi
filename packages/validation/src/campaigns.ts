import { z } from 'zod';
import { paged, PageQuery } from './common/pagination.js';
import { Timestamp, Uuid } from './common/primitives.js';

/** BR-CMP-1. */
export const CampaignType = z.enum(['announcement', 'promotion', 'activity_reminder']).meta({ id: 'CampaignType' });
export type CampaignType = z.infer<typeof CampaignType>;

/** BR-CMP-2 (Q-54, Q-55): explorers only; suspended, deleted and departing accounts never. */
export const CampaignAudience = z
  .enum(['followers', 'members', 'past_participants', 'session_participants'])
  .meta({
    id: 'CampaignAudience',
    description:
      '`followers` (muted followers are left out of promotions, which go to followers only), `members` (active), `past_participants` (approved bookings of sessions that started in the last 12 months), `session_participants` (approved bookings of one session).',
  });
export type CampaignAudience = z.infer<typeof CampaignAudience>;

export const CampaignStatus = z.enum(['draft', 'scheduled', 'sending', 'sent', 'cancelled', 'failed']).meta({ id: 'CampaignStatus' });
export type CampaignStatus = z.infer<typeof CampaignStatus>;

/** Notifications keep 80 and 500 characters, so campaigns allow exactly that (no silent clipping). */
export const CAMPAIGN_TITLE_MAX = 80;
export const CAMPAIGN_BODY_MAX = 500;

const Title = z.string().trim().min(1).max(CAMPAIGN_TITLE_MAX);
const Body = z.string().trim().min(1).max(CAMPAIGN_BODY_MAX);

/**
 * Q-56: promotions go to followers only (Q-16); a reminder is about one session and goes to its
 * participants; a session goes only with `session_participants`. Returns the first problem, or null. Shared by the contract and the API.
 */
export function campaignShapeIssue(v: {
  type: CampaignType;
  audience: CampaignAudience;
  sessionId?: string | null;
}): { path: 'audience' | 'sessionId'; message: string } | null {
  // Q-16: promotions go only to followers who have not muted the club (following is the opt-in).
  if (v.type === 'promotion' && v.audience !== 'followers') return { path: 'audience', message: 'Promotions go to `followers` only (Q-16)' };
  if (v.type === 'activity_reminder' && (v.audience !== 'session_participants' || !v.sessionId)) {
    return { path: 'audience', message: 'An activity reminder goes to `session_participants` of one session (`sessionId`)' };
  }
  if (v.audience === 'session_participants' && !v.sessionId) return { path: 'sessionId', message: 'Required for `session_participants`' };
  if (v.sessionId && v.audience !== 'session_participants') return { path: 'sessionId', message: 'Only with `session_participants`' };
  return null;
}

function checkShape(v: { type: CampaignType; audience: CampaignAudience; sessionId?: string | null }, ctx: z.RefinementCtx) {
  const issue = campaignShapeIssue(v);
  if (issue) ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message });
}

export const CreateCampaignRequest = z
  .strictObject({
    type: CampaignType,
    audience: CampaignAudience,
    title: Title,
    body: Body,
    sessionId: Uuid.optional().meta({ description: 'For `session_participants` (and every `activity_reminder`)' }),
    activityId: Uuid.optional().meta({ description: 'An activity of the club to link to' }),
  })
  .superRefine(checkShape)
  .meta({
    id: 'CreateCampaignRequest',
    examples: [{ type: 'promotion', audience: 'followers', title: 'Spring bouldering course', body: 'Eight weeks, all levels. Spots are limited.' }],
  });
export type CreateCampaignRequest = z.infer<typeof CreateCampaignRequest>;

/** Drafts only (BR-CMP-4). The type and audience rules are checked again on the result. */
export const UpdateCampaignRequest = z
  .strictObject({
    type: CampaignType.optional(),
    audience: CampaignAudience.optional(),
    title: Title.optional(),
    body: Body.optional(),
    sessionId: Uuid.nullable().optional(),
    activityId: Uuid.nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to change' })
  .meta({ id: 'UpdateCampaignRequest', examples: [{ body: 'Eight weeks, all levels. Only 6 spots left!' }] });
export type UpdateCampaignRequest = z.infer<typeof UpdateCampaignRequest>;

export const SendCampaignRequest = z
  .strictObject({
    scheduledAt: Timestamp.optional().meta({ description: 'Send later, at this future time; omit to send now' }),
  })
  .meta({ id: 'SendCampaignRequest', examples: [{}, { scheduledAt: '2027-02-01T08:00:00Z' }] });
export type SendCampaignRequest = z.infer<typeof SendCampaignRequest>;

const EXAMPLE_CAMPAIGN = {
  id: '5e7a9c1b-3d5f-4a7b-9c1d-3e5f7a9b1c3d',
  clubId: '5d2e8c1a-9b7f-4e3d-8c2b-1a0f9e8d7c61',
  type: 'promotion',
  audience: 'followers',
  title: 'Spring bouldering course',
  body: 'Eight weeks, all levels. Spots are limited.',
  sessionId: null,
  activityId: null,
  status: 'sent',
  scheduledAt: null,
  sentAt: '2027-01-15T09:00:04Z',
  recipientCount: 312,
  failureReason: null,
  createdAt: '2027-01-15T08:55:00Z',
} as const;

export const CampaignView = z
  .object({
    id: Uuid,
    clubId: Uuid,
    type: CampaignType,
    audience: CampaignAudience,
    title: z.string(),
    body: z.string(),
    sessionId: Uuid.nullable(),
    activityId: Uuid.nullable(),
    status: CampaignStatus,
    scheduledAt: Timestamp.nullable(),
    sentAt: Timestamp.nullable(),
    recipientCount: z.int().meta({ description: 'People reached so far' }),
    failureReason: z.string().nullable().meta({ description: 'Why a campaign was not sent (Q-57)' }),
    createdAt: Timestamp,
  })
  .meta({ id: 'CampaignView', examples: [EXAMPLE_CAMPAIGN] });
export type CampaignView = z.infer<typeof CampaignView>;

export const CampaignPage = paged(CampaignView, 'CampaignPage', { examples: [{ data: [EXAMPLE_CAMPAIGN], page: { nextCursor: null, hasMore: false } }] });
export type CampaignPage = z.infer<typeof CampaignPage>;

export const CampaignsQuery = PageQuery.extend({ status: CampaignStatus.optional() });
export type CampaignsQuery = z.infer<typeof CampaignsQuery>;

export const AdminCampaignsQuery = CampaignsQuery.extend({ clubId: Uuid.optional() });
export type AdminCampaignsQuery = z.infer<typeof AdminCampaignsQuery>;
