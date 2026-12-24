import { z } from 'zod';
import { paged, PageQuery } from './common/pagination.js';
import { IsoDate, Timestamp, Uuid } from './common/primitives.js';
import { ReportReason, ReportTargetType } from './social.js';

/**
 * Platform administration (M13). Every route is admin-only (BR-ADM-1); every write is audit-logged
 * in its own transaction (BR-ADM-2).
 */

const EXAMPLE_USER_ID = '0b8f9a2e-5c1d-4e3f-8a7b-000000000011';
const EXAMPLE_CLUB_ID = '5d2e8c1a-9b7f-4e3d-8c2b-1a0f9e8d7c61';
const EXAMPLE_AT = '2027-01-12T10:00:00Z';

/** BR-ADM-3: suspensions, restores, unpublishing and content removal all need a reason. */
export const AdminReason = z.string().trim().min(3).max(1000).meta({ description: 'Why; recorded in the audit log and sent to the affected party' });

export const AdminActionRequest = z
  .strictObject({ reason: AdminReason })
  .meta({ id: 'AdminActionRequest', examples: [{ reason: 'Repeated harassment reported by several members.' }] });
export type AdminActionRequest = z.infer<typeof AdminActionRequest>;

const AccountType = z.enum(['explorer', 'club', 'admin']);
const UserStatus = z.enum(['active', 'suspended', 'pending_deletion', 'deleted']);
const ClubStatus = z.enum(['active', 'suspended']);
const VerificationStatus = z.enum(['unverified', 'pending', 'needs_info', 'verified', 'rejected']);

const Search = z.string().trim().min(2).max(100);

// -------------------------------------------------------------------- users

export const AdminUsersQuery = PageQuery.extend({
  accountType: AccountType.optional(),
  status: UserStatus.optional(),
  q: Search.optional().meta({ description: 'Part of the email or display name' }),
});
export type AdminUsersQuery = z.infer<typeof AdminUsersQuery>;

const EXAMPLE_ADMIN_USER = {
  id: EXAMPLE_USER_ID,
  email: 'alex@example.com',
  accountType: 'explorer',
  status: 'active',
  displayName: 'Alex',
  username: 'alex.explores',
  createdAt: EXAMPLE_AT,
  suspendedAt: null,
} as const;

export const AdminUserSummary = z
  .object({
    id: Uuid,
    email: z.string(),
    accountType: AccountType,
    status: UserStatus,
    displayName: z.string(),
    username: z.string().nullable(),
    createdAt: Timestamp,
    suspendedAt: Timestamp.nullable(),
  })
  .meta({ id: 'AdminUserSummary', examples: [EXAMPLE_ADMIN_USER] });
export type AdminUserSummary = z.infer<typeof AdminUserSummary>;

export const AdminUserPage = paged(AdminUserSummary, 'AdminUserPage', { examples: [{ data: [EXAMPLE_ADMIN_USER], page: { nextCursor: null, hasMore: false } }] });
export type AdminUserPage = z.infer<typeof AdminUserPage>;

/** The full record, contact details included: each view is audit-logged (RBAC). */
export const AdminUserView = AdminUserSummary.extend({
  phone: z.string().nullable(),
  dateOfBirth: IsoDate.nullable(),
  city: z.string().nullable(),
  bio: z.string().nullable(),
  deletionRequestedAt: Timestamp.nullable(),
  staffOf: z.array(z.object({ clubId: Uuid, name: z.string(), role: z.enum(['owner', 'manager']) })),
  bookingCount: z.int().meta({ description: 'Bookings in any status' }),
  openReportsAgainst: z.int().meta({ description: 'Open or escalated reports about this user' }),
}).meta({
  id: 'AdminUserView',
  examples: [
    { ...EXAMPLE_ADMIN_USER, phone: null, dateOfBirth: '1990-03-04', city: 'Budapest', bio: null, deletionRequestedAt: null, staffOf: [], bookingCount: 4, openReportsAgainst: 0 },
  ],
});
export type AdminUserView = z.infer<typeof AdminUserView>;

// -------------------------------------------------------------------- clubs

export const AdminClubsQuery = PageQuery.extend({
  status: ClubStatus.optional(),
  verificationStatus: VerificationStatus.optional(),
  q: Search.optional().meta({ description: 'Part of the name or slug' }),
});
export type AdminClubsQuery = z.infer<typeof AdminClubsQuery>;

const EXAMPLE_ADMIN_CLUB = {
  id: EXAMPLE_CLUB_ID,
  slug: 'boulder-buda',
  name: 'Boulder Buda',
  status: 'active',
  verificationStatus: 'verified',
  subscriptionStatus: 'active',
  createdAt: EXAMPLE_AT,
  suspendedAt: null,
} as const;

export const AdminClubSummary = z
  .object({
    id: Uuid,
    slug: z.string(),
    name: z.string(),
    status: ClubStatus,
    verificationStatus: VerificationStatus,
    subscriptionStatus: z.enum(['inactive', 'active', 'past_due', 'canceled']).nullable(),
    createdAt: Timestamp,
    suspendedAt: Timestamp.nullable(),
  })
  .meta({ id: 'AdminClubSummary', examples: [EXAMPLE_ADMIN_CLUB] });
export type AdminClubSummary = z.infer<typeof AdminClubSummary>;

export const AdminClubPage = paged(AdminClubSummary, 'AdminClubPage', { examples: [{ data: [EXAMPLE_ADMIN_CLUB], page: { nextCursor: null, hasMore: false } }] });
export type AdminClubPage = z.infer<typeof AdminClubPage>;

export const AdminClubView = AdminClubSummary.extend({
  owner: z.object({ id: Uuid, email: z.string(), displayName: z.string() }).nullable(),
  managerCount: z.int(),
  publishedActivityCount: z.int(),
  upcomingSessionCount: z.int(),
  openReportsAgainst: z.int().meta({ description: 'Open or escalated reports about the club, its activities, media and messages' }),
}).meta({
  id: 'AdminClubView',
  examples: [
    {
      ...EXAMPLE_ADMIN_CLUB,
      owner: { id: EXAMPLE_USER_ID, email: 'owner@example.com', displayName: 'Owner' },
      managerCount: 2,
      publishedActivityCount: 3,
      upcomingSessionCount: 12,
      openReportsAgainst: 0,
    },
  ],
});
export type AdminClubView = z.infer<typeof AdminClubView>;

// --------------------------------------------------------------- activities

export const AdminActivitiesQuery = PageQuery.extend({
  status: z.enum(['draft', 'published', 'unpublished', 'archived']).optional(),
  clubId: Uuid.optional(),
  unpublishedByAdmin: z.stringbool().optional(),
  q: Search.optional().meta({ description: 'Part of the title' }),
});
export type AdminActivitiesQuery = z.infer<typeof AdminActivitiesQuery>;

const EXAMPLE_ADMIN_ACTIVITY = {
  id: '3e5a7c9b-1d2f-4a6b-8c0d-2e4f6a8b0c1d',
  title: 'Beginner bouldering',
  status: 'published',
  unpublishedByAdmin: false,
  club: { id: EXAMPLE_CLUB_ID, name: 'Boulder Buda', status: 'active' },
  nextSessionAt: '2027-01-20T17:00:00Z',
  createdAt: EXAMPLE_AT,
} as const;

export const AdminActivitySummary = z
  .object({
    id: Uuid,
    title: z.string(),
    status: z.enum(['draft', 'published', 'unpublished', 'archived']),
    unpublishedByAdmin: z.boolean(),
    club: z.object({ id: Uuid, name: z.string(), status: ClubStatus }),
    nextSessionAt: Timestamp.nullable().meta({ description: 'The next scheduled session' }),
    createdAt: Timestamp,
  })
  .meta({ id: 'AdminActivitySummary', examples: [EXAMPLE_ADMIN_ACTIVITY] });
export type AdminActivitySummary = z.infer<typeof AdminActivitySummary>;

export const AdminActivityPage = paged(AdminActivitySummary, 'AdminActivityPage', {
  examples: [{ data: [EXAMPLE_ADMIN_ACTIVITY], page: { nextCursor: null, hasMore: false } }],
});
export type AdminActivityPage = z.infer<typeof AdminActivityPage>;

// ------------------------------------------------------------------ reports

export const ReportStatus = z.enum(['open', 'escalated', 'dismissed', 'actioned']).meta({ id: 'ReportStatus' });
export type ReportStatus = z.infer<typeof ReportStatus>;

export const AdminReportsQuery = PageQuery.extend({
  status: ReportStatus.optional().meta({ description: 'Default: the queue, `open` and `escalated`' }),
  targetType: ReportTargetType.optional(),
});
export type AdminReportsQuery = z.infer<typeof AdminReportsQuery>;

/**
 * What a report is about, as it is now. `exists` is false when the target is gone. For a message,
 * only that message is shown, never the rest of its conversation.
 */
export const ReportTargetSummary = z
  .object({
    exists: z.boolean(),
    label: z.string().nullable().meta({ description: 'A name or title to show' }),
    status: z.string().nullable().meta({ description: 'The target’s own status (account, club, activity, media or content status; `removed` once removed)' }),
    ownerUserId: Uuid.nullable().meta({ description: 'The person responsible: the user, the media owner or the message’s author' }),
    clubId: Uuid.nullable().meta({ description: 'The club concerned, if any' }),
    body: z.string().nullable().meta({ description: 'The text of a message, post, comment or story caption, kept for review even after removal' }),
  })
  .meta({ id: 'ReportTargetSummary' });
export type ReportTargetSummary = z.infer<typeof ReportTargetSummary>;

const EXAMPLE_REPORT = {
  id: '3a5c7e9b-1d3f-4b5c-8e7a-9b1d3f5a7c9e',
  targetType: 'user',
  targetId: '0b8f9a2e-5c1d-4e3f-8a7b-000000000013',
  reason: 'harassment',
  details: 'Repeated rude messages.',
  status: 'escalated',
  reporter: { id: EXAMPLE_USER_ID, displayName: 'Alex' },
  handledBy: null,
  handledAt: null,
  resolutionNote: null,
  createdAt: EXAMPLE_AT,
} as const;

export const AdminReportSummary = z
  .object({
    id: Uuid,
    targetType: ReportTargetType,
    targetId: Uuid,
    reason: ReportReason,
    details: z.string().nullable(),
    status: ReportStatus,
    reporter: z.object({ id: Uuid, displayName: z.string() }).meta({ description: 'Never shown to the club or the reported party (BR-SAF-4)' }),
    handledBy: Uuid.nullable(),
    handledAt: Timestamp.nullable(),
    resolutionNote: z.string().nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'AdminReportSummary', examples: [EXAMPLE_REPORT] });
export type AdminReportSummary = z.infer<typeof AdminReportSummary>;

export const AdminReportPage = paged(AdminReportSummary, 'AdminReportPage', { examples: [{ data: [EXAMPLE_REPORT], page: { nextCursor: null, hasMore: false } }] });
export type AdminReportPage = z.infer<typeof AdminReportPage>;

export const AdminReportView = AdminReportSummary.extend({
  target: ReportTargetSummary,
  otherOpenReports: z.int().meta({ description: 'Other open or escalated reports about the same target' }),
}).meta({
  id: 'AdminReportView',
  examples: [
    {
      ...EXAMPLE_REPORT,
      target: { exists: true, label: 'Chris', status: 'active', ownerUserId: EXAMPLE_REPORT.targetId, clubId: null, body: null },
      otherOpenReports: 1,
    },
  ],
});
export type AdminReportView = z.infer<typeof AdminReportView>;

export const DismissReportRequest = z
  .strictObject({ note: z.string().trim().min(3).max(1000).optional().meta({ description: 'Why nothing was done; for the audit log' }) })
  .meta({ id: 'DismissReportRequest', examples: [{ note: 'Disagreement, not harassment.' }] });
export type DismissReportRequest = z.infer<typeof DismissReportRequest>;

export const RemoveContentRequest = z
  .strictObject({
    reason: AdminReason,
    suspendAuthor: z.boolean().default(false).meta({ description: 'Also suspend the person responsible (not for a club or an admin)' }),
  })
  .meta({ id: 'RemoveContentRequest', examples: [{ reason: 'Threatening message.', suspendAuthor: true }] });
export type RemoveContentRequest = z.infer<typeof RemoveContentRequest>;

// --------------------------------------------------------------- audit logs

export const AuditLogsQuery = PageQuery.extend({
  actorUserId: Uuid.optional(),
  targetType: z.string().trim().min(1).max(50).optional(),
  targetId: Uuid.optional(),
  action: z.string().trim().min(1).max(100).optional().meta({ description: 'Exact action, e.g. `admin.user.suspended`' }),
  from: Timestamp.optional(),
  to: Timestamp.optional(),
});
export type AuditLogsQuery = z.infer<typeof AuditLogsQuery>;

const EXAMPLE_AUDIT = {
  id: '4b6d8f0a-2c4e-4a6b-8c0d-3e5f7a9b1c2d',
  actor: { userId: EXAMPLE_USER_ID, role: 'admin' },
  action: 'admin.user.suspended',
  targetType: 'user',
  targetId: '0b8f9a2e-5c1d-4e3f-8a7b-000000000013',
  clubId: null,
  metadata: { reason: 'Repeated harassment.' },
  requestId: 'req-123',
  createdAt: EXAMPLE_AT,
} as const;

export const AuditLogView = z
  .object({
    id: Uuid,
    actor: z.object({ userId: Uuid.nullable(), role: z.string() }),
    action: z.string(),
    targetType: z.string(),
    targetId: Uuid.nullable(),
    clubId: Uuid.nullable(),
    metadata: z.record(z.string(), z.unknown()).nullable().meta({ description: 'Ids and reasons only' }),
    requestId: z.string().nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'AuditLogView', examples: [EXAMPLE_AUDIT] });
export type AuditLogView = z.infer<typeof AuditLogView>;

export const AuditLogPage = paged(AuditLogView, 'AuditLogPage', { examples: [{ data: [EXAMPLE_AUDIT], page: { nextCursor: null, hasMore: false } }] });
export type AuditLogPage = z.infer<typeof AuditLogPage>;

// ------------------------------------------------------ dashboard and stats

/** Counts across the platform. */
export const AdminDashboard = z
  .object({
    queues: z.object({
      reports: z.int().meta({ description: 'The admins’ report queue (Q-40): escalated reports, and open ones no club handles' }),
      moderationOpen: z.int(),
      moderationEscalated: z.int(),
      verificationRequests: z.int().meta({ description: 'Submitted or waiting for more information' }),
    }),
    totals: z.object({
      explorers: z.int().meta({ description: 'Not deleted' }),
      clubAccounts: z.int().meta({ description: 'Not deleted' }),
      suspendedUsers: z.int(),
      clubs: z.int(),
      verifiedClubs: z.int(),
      suspendedClubs: z.int(),
      publishedActivities: z.int(),
      upcomingSessions: z.int(),
      bookingsLast30Days: z.int(),
      visiblePosts: z.int().meta({ description: 'Posts not hidden or removed (M9)' }),
      liveStories: z.int().meta({ description: 'Unexpired stories (M9)' }),
      activeReviews: z.int().meta({ description: 'Reviews not removed (M10)' }),
      campaignsSentLast30Days: z.int().meta({ description: 'Campaigns sent in the last 30 days (M11)' }),
      campaignsSending: z.int().meta({ description: 'Campaigns being delivered now; one that stays here is stuck (M11)' }),
    }),
    generatedAt: Timestamp,
  })
  .meta({
    id: 'AdminDashboard',
    examples: [
      {
        queues: { reports: 3, moderationOpen: 5, moderationEscalated: 1, verificationRequests: 2 },
        totals: { explorers: 1200, clubAccounts: 40, suspendedUsers: 2, clubs: 35, verifiedClubs: 30, suspendedClubs: 1, publishedActivities: 90, upcomingSessions: 410, bookingsLast30Days: 860, visiblePosts: 5400, liveStories: 120, activeReviews: 310, campaignsSentLast30Days: 18, campaignsSending: 0 },
        generatedAt: EXAMPLE_AT,
      },
    ],
  });
export type AdminDashboard = z.infer<typeof AdminDashboard>;

/** At most 366 days, in whole UTC days. */
export const PlatformStatsQuery = z
  .object({ from: IsoDate, to: IsoDate.meta({ description: 'Inclusive' }) })
  .refine((v) => v.from <= v.to, { message: '`from` must not be after `to`', path: ['from'] })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < 366, { message: 'At most 366 days', path: ['to'] });
export type PlatformStatsQuery = z.infer<typeof PlatformStatsQuery>;

const EXAMPLE_DAY = {
  date: '2027-01-12',
  newExplorers: 14,
  newClubAccounts: 1,
  newClubs: 1,
  bookingsRequested: 40,
  bookingsApproved: 33,
  messagesSent: 210,
  reportsFiled: 2,
  reviewsPosted: 3,
} as const;

export const PlatformStats = z
  .object({
    from: IsoDate,
    to: IsoDate,
    days: z.array(
      z.object({
        date: IsoDate,
        newExplorers: z.int(),
        newClubAccounts: z.int(),
        newClubs: z.int(),
        bookingsRequested: z.int().meta({ description: 'Bookings created that day' }),
        bookingsApproved: z.int().meta({ description: 'Bookings that reached `approved` that day' }),
        messagesSent: z.int().meta({ description: 'Messages written that day (a broadcast counts once per recipient)' }),
        reportsFiled: z.int(),
        reviewsPosted: z.int(),
      }),
    ),
  })
  .meta({ id: 'PlatformStats', examples: [{ from: '2027-01-12', to: '2027-01-12', days: [EXAMPLE_DAY] }] });
export type PlatformStats = z.infer<typeof PlatformStats>;
