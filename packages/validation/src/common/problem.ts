import { z } from 'zod';

/**
 * Stable machine-readable error codes (API_STANDARDS §4). Clients branch on these, never on `title` or `detail`.
 * Add codes here as features land; never rename or reuse one.
 */
export const ERROR_CODES = [
  // Generic
  'VALIDATION_FAILED',
  'BAD_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'CSRF_REJECTED',
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'BUSINESS_RULE_VIOLATION',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
  // Authentication & accounts
  'INVALID_CREDENTIALS',
  'EMAIL_TAKEN',
  'USERNAME_TAKEN',
  'AGE_REQUIREMENT_NOT_MET',
  'REFRESH_TOKEN_INVALID',
  'PASSWORD_RESET_INVALID',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_PENDING_DELETION',
  'DELETION_ALREADY_REQUESTED',
  // Categories
  'UNKNOWN_CATEGORY',
  // Pagination
  'INVALID_CURSOR',
  // Media and moderation
  'MEDIA_TYPE_NOT_ALLOWED',
  'MEDIA_TOO_LARGE',
  'UPLOAD_NOT_FOUND',
  'MEDIA_VALIDATION_FAILED',
  'MEDIA_INVALID_STATE',
  'APPEAL_NOT_ALLOWED',
  'CASE_NOT_OPEN',
  'INVALID_AVATAR',
  // Clubs, staff, verification, subscriptions
  'CLUB_SLUG_TAKEN',
  'INVALID_CLUB_MEDIA',
  'ALREADY_STAFF',
  'INVITATION_EXISTS',
  'INVITATION_INVALID',
  'INVITATION_EMAIL_MISMATCH',
  'OWNER_CANNOT_LEAVE',
  'CANNOT_CHANGE_OWNER',
  'VERIFICATION_ALREADY_OPEN',
  'VERIFICATION_NOT_ALLOWED',
  'REQUEST_NOT_OPEN',
  'INVALID_DOCUMENT',
  'OWNS_CLUBS',
  // Activities and sessions
  'CLUB_NOT_VERIFIED',
  'SUBSCRIPTION_REQUIRED',
  'ACTIVITY_INCOMPLETE',
  'ACTIVITY_NOT_DRAFT',
  'ACTIVITY_INVALID_STATE',
  'ACTIVITY_LOCKED_BY_ADMIN',
  'NO_UPCOMING_SESSION',
  'INVALID_LOCATION',
  'INVALID_TIMEZONE',
  'INVALID_ACTIVITY_MEDIA',
  'SESSION_IN_PAST',
  'SESSION_INVALID_STATE',
  'CAPACITY_BELOW_RESERVED',
  'SERIES_INVALID_STATE',
  // Bookings, waitlists and attendance
  'SESSION_FULL',
  'SESSION_NOT_BOOKABLE',
  'SESSION_NOT_FULL',
  'BOOKING_EXISTS',
  'BOOKING_INVALID_STATE',
  'WAITLIST_ENTRY_EXISTS',
  'WAITLIST_INVALID_STATE',
  'WAITLIST_OFFER_PENDING',
  'OFFER_EXPIRED',
  'NO_FREE_SEAT',
  'ATTENDANCE_WINDOW_CLOSED',
  'TICKET_NOT_VALID',
  // Social and safety
  'CANNOT_FOLLOW_SELF',
  'CANNOT_BLOCK_SELF',
  'CANNOT_REPORT_SELF',
  'NOT_FOLLOWING',
  'ALREADY_REPORTED',
  // Messaging
  'CANNOT_MESSAGE',
  'CANNOT_MESSAGE_SELF',
  'CLIENT_MESSAGE_ID_REUSED',
  // Administration
  'CANNOT_SUSPEND_ADMIN',
  'USER_INVALID_STATE',
  'CLUB_INVALID_STATE',
  'REPORT_NOT_OPEN',
  // Community
  'POST_NOT_ALLOWED',
  'INVALID_POST_MEDIA',
  'PIN_LIMIT_REACHED',
  'MEMBERSHIP_EXISTS',
  'MEMBERSHIP_INVALID_STATE',
  'NOT_A_MEMBER',
  'REPORT_NOT_CLUB',
  // Reviews
  'REVIEW_NOT_ALLOWED',
  'REVIEW_EXISTS',
  // Campaigns
  'CAMPAIGN_INVALID_STATE',
  'INVALID_CAMPAIGN_TARGET',
  // Idempotency-Key (API_STANDARDS §11), raised by @nestjs/idempotency
  'IDEMPOTENCY_KEY_REQUIRED',
  'IDEMPOTENCY_KEY_INVALID',
  'IDEMPOTENCY_KEY_REUSED',
  'IDEMPOTENCY_KEY_IN_USE',
] as const;

export const ErrorCode = z.enum(ERROR_CODES).meta({ id: 'ErrorCode', description: 'Stable error code' });
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ProblemFieldError = z
  .object({
    path: z.string().meta({ description: 'Location of the invalid value, e.g. `body.email` or `query.limit`' }),
    message: z.string(),
  })
  .meta({ id: 'ProblemFieldError' });

/** RFC 9457 problem details, served as `application/problem+json`. */
export const ProblemDetails = z
  .object({
    type: z.string().meta({ description: 'URI reference identifying the problem type' }),
    title: z.string(),
    status: z.int().min(400).max(599),
    code: ErrorCode,
    detail: z.string().optional(),
    requestId: z.string().optional(),
    errors: z.array(ProblemFieldError).optional(),
  })
  .meta({
    id: 'ProblemDetails',
    description: 'RFC 9457 problem details',
    examples: [
      {
        type: 'https://api.example.com/problems/not-found',
        title: 'Not Found',
        status: 404,
        code: 'NOT_FOUND',
        requestId: '5b0f3c1e-2d0a-4a6f-9c1e-7f2b8a9d0e11',
      },
    ],
  });
export type ProblemDetails = z.infer<typeof ProblemDetails>;
