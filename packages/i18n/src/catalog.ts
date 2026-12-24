import type { components, ErrorCode } from '@hobbi/types';

type S = components['schemas'];
type Enum<N extends keyof S> = S[N] extends string ? S[N] : never;

/** The 12 API category slugs (apps/api/drizzle/0002_seed_category_catalogue.sql). */
export type CategorySlug =
  | 'sports'
  | 'outdoors'
  | 'fitness'
  | 'dance'
  | 'music'
  | 'arts-crafts'
  | 'food-drink'
  | 'games'
  | 'learning'
  | 'technology'
  | 'social'
  | 'volunteering';

/**
 * Domain vocabulary shared by web and native (FD-06). Keys are the API's own enums, so a new enum
 * value or error code in the contract fails the build until both languages translate it.
 * App-specific UI copy lives in each app.
 */
export interface Catalog {
  /** Category names by slug; the API returns English names only (G-03). */
  categories: Record<CategorySlug, string>;
  /** Messages for problem `code`s; shown instead of the API's English `detail`. */
  errors: Record<ErrorCode, string>;
  /** Generic messages for client-side failures with no problem code. */
  failures: { network: string; server: string; unexpected: string; rateLimited: string };
  /** Short notification titles by `type`; the API text is the fallback (G-03). */
  notifications: Record<Enum<'NotificationType'>, string>;
  status: {
    booking: Record<Enum<'BookingStatus'>, string>;
    waitlist: Record<Enum<'WaitlistStatus'>, string>;
    membership: Record<Enum<'MembershipStatus'>, string>;
    verification: Record<Enum<'ClubVerificationStatus'>, string>;
    verificationRequest: Record<Enum<'VerificationRequestStatus'>, string>;
    subscription: Record<Enum<'SubscriptionStatus'>, string>;
    activity: Record<Enum<'ActivityStatus'>, string>;
    session: Record<Enum<'ActivitySessionStatus'>, string>;
    account: Record<Enum<'AccountStatus'>, string>;
    media: Record<Enum<'MediaStatus'>, string>;
    campaign: Record<Enum<'CampaignStatus'>, string>;
    report: Record<Enum<'ReportStatus'>, string>;
    moderation: Record<Enum<'ModerationCaseStatus'>, string>;
    attendance: Record<Enum<'AttendanceStatus'>, string>;
    content: Record<Enum<'ContentStatus'>, string>;
    attended: string;
  };
  accountType: Record<Enum<'AccountType'>, string>;
  permissions: Record<Enum<'ClubPermission'>, string>;
  reportReasons: Record<Enum<'ReportReason'>, string>;
  campaignTypes: Record<Enum<'CampaignType'>, string>;
  campaignAudiences: Record<Enum<'CampaignAudience'>, string>;
  postVisibility: Record<Enum<'PostVisibility'>, string>;
}
