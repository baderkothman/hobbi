import { pgEnum } from 'drizzle-orm/pg-core';

/** DATABASE_DESIGN.md §5. Values are append-only: never rename or remove one in place. */
export const accountType = pgEnum('account_type', ['explorer', 'club', 'admin']);
export const userStatus = pgEnum('user_status', ['active', 'suspended', 'pending_deletion', 'deleted']);
export const emailTokenPurpose = pgEnum('email_token_purpose', ['password-reset', 'email-verification']);
export const mediaPurpose = pgEnum('media_purpose', [
  'avatar',
  'post',
  'story',
  'activity_cover',
  'club_logo',
  'club_cover',
  'verification_document',
]);
export const mediaKind = pgEnum('media_kind', ['image', 'video', 'document']);
export const mediaStatus = pgEnum('media_status', [
  'awaiting_upload',
  'uploaded',
  'pending_moderation',
  'approved',
  'rejected',
  'failed',
  'deleted',
]);
export const caseKind = pgEnum('case_kind', ['initial', 'appeal']);
export const caseStatus = pgEnum('case_status', ['open', 'escalated', 'approved', 'rejected']);
export const clubStatus = pgEnum('club_status', ['active', 'suspended']);
export const verificationStatus = pgEnum('verification_status', ['unverified', 'pending', 'needs_info', 'verified', 'rejected']);
export const verificationRequestStatus = pgEnum('verification_request_status', [
  'submitted',
  'needs_info',
  'approved',
  'rejected',
  'withdrawn',
]);
export const verificationDocumentType = pgEnum('verification_document_type', [
  'business_registration',
  'identity',
  'proof_of_address',
  'other',
]);
export const subscriptionStatus = pgEnum('subscription_status', ['inactive', 'active', 'past_due', 'canceled']);
export const staffRole = pgEnum('staff_role', ['owner', 'manager']);
export const clubPermission = pgEnum('club_permission', [
  'club.profile',
  'activities.manage',
  'bookings.manage',
  'community.moderate',
  'messaging',
  'campaigns.manage',
  'analytics.view',
  'exports.download',
]);
export const invitationStatus = pgEnum('invitation_status', ['pending', 'accepted', 'revoked', 'expired']);
export const membershipMode = pgEnum('membership_mode', ['open', 'approval']);
export const activityStatus = pgEnum('activity_status', ['draft', 'published', 'unpublished', 'archived']);
export const sessionStatus = pgEnum('session_status', ['scheduled', 'cancelled', 'completed']);
export const seriesStatus = pgEnum('series_status', ['active', 'ended']);
export const seriesFrequency = pgEnum('series_frequency', ['daily', 'weekly']);
export const bookingStatus = pgEnum('booking_status', ['pending', 'approved', 'rejected', 'cancelled', 'expired']);
/** Who caused a booking change: the explorer, the club's staff, or the system (sweeps, cascades). */
export const bookingActor = pgEnum('booking_actor', ['explorer', 'club', 'system']);
export const waitlistStatus = pgEnum('waitlist_status', ['waiting', 'offered', 'accepted', 'declined', 'expired', 'left', 'removed']);
export const attendanceStatus = pgEnum('attendance_status', ['present', 'absent', 'excused']);
export const checkinMethod = pgEnum('checkin_method', ['manual', 'ticket']);
/** BR-NTF-2: every type, defined up front so later producers need no enum migration. */
export const notificationType = pgEnum('notification_type', [
  'booking.requested',
  'booking.approved',
  'booking.rejected',
  'booking.cancelled',
  'waitlist.offered',
  'waitlist.offer_expiring',
  'membership.requested',
  'membership.approved',
  'message.received',
  'activity.reminder',
  'session.changed',
  'session.cancelled',
  'announcement',
  'campaign',
  'verification.decided',
  'moderation.decided',
  'review.replied',
  // M13 admin actions (Q-37)
  'club.suspended',
  'club.restored',
  'activity.unpublished',
  'content.removed',
]);
export const devicePlatform = pgEnum('device_platform', ['ios', 'android']);
export const reportTarget = pgEnum('report_target', ['user', 'post', 'comment', 'story', 'message', 'club', 'activity', 'review', 'media']);
/** Q-33 (decided list). */
export const reportReason = pgEnum('report_reason', ['spam', 'harassment', 'hate', 'violence', 'sexual_content', 'scam', 'impersonation', 'other']);
export const reportStatus = pgEnum('report_status', ['open', 'escalated', 'dismissed', 'actioned']);
export const conversationKind = pgEnum('conversation_kind', ['user_user', 'user_club']);
export const messageKind = pgEnum('message_kind', ['text', 'broadcast', 'system']);
export const membershipStatus = pgEnum('membership_status', ['pending', 'active', 'rejected', 'withdrawn', 'removed', 'left']);
export const postVisibility = pgEnum('post_visibility', ['public', 'followers', 'members']);
/** Posts, comments and stories: `hidden` by club moderators, `removed` by admins (Q-38). */
export const contentStatus = pgEnum('content_status', ['active', 'hidden', 'removed']);
export const campaignType = pgEnum('campaign_type', ['announcement', 'promotion', 'activity_reminder']);
export const campaignAudience = pgEnum('campaign_audience', ['followers', 'members', 'past_participants', 'session_participants']);
export const campaignStatus = pgEnum('campaign_status', ['draft', 'scheduled', 'sending', 'sent', 'cancelled', 'failed']);
