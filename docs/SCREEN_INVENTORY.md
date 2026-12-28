# Screen Inventory

Status: **Approved 2026-12-24** (decisions FD-01 to FD-14 in [DECISIONS.md](DECISIONS.md) Part C). It is derived from [FEATURE_MATRIX.md](FEATURE_MATRIX.md), [RBAC_MATRIX.md](RBAC_MATRIX.md), [BUSINESS_RULES.md](BUSINESS_RULES.md) and `apps/api/openapi.json` (193 operations). The operations behind each screen are listed in [SCREEN_ENDPOINT_MATRIX.md](SCREEN_ENDPOINT_MATRIX.md), and the navigation in [NAVIGATION_AND_USER_JOURNEYS.md](NAVIGATION_AND_USER_JOURNEYS.md).

**Legend**

- **Role:**
  - `anon`: signed-out visitor.
  - `E`: explorer account.
  - `C`: club account, acting as owner or manager. The required club permission is shown in brackets.
  - `A`: platform admin.
- **Platform:**
  - `W`: web (`apps/web`), responsive from 360 px to desktop.
  - `N`: native (`apps/mobile`), iOS and Android, phone and tablet.
- **Status:** every screen is **Planned**. `⚠` marks a screen that is partly blocked by an item in [FRONTEND_API_GAPS.md](FRONTEND_API_GAPS.md).
- **Account types are separate logins.** A club account cannot book or follow (BR-CLB-1, BR-CLB-8), so each account type gets its own app shell.

**Web route convention:**

- Every web route is prefixed with `/{lang}`, which is `en` or `ar` (see FRONTEND_ARCHITECTURE §5). The prefix is left out in the tables below.
- Two routes keep their exact paths because the API's environment fixes them: `/reset-password` (`PASSWORD_RESET_URL`) and `/club-invitations/accept` (`CLUB_INVITATION_URL`). Each of them redirects to the localized page.

## 1. Public and authentication

| ID | Screen | Role | Platform | Web route | Native route | Notes |
|---|---|---|---|---|---|---|
| P01 | Public home | anon E | W | `/` | n/a | Server-rendered: categories and upcoming activities. Signed-in explorers are sent to E01. |
| P02 | Public activity page | anon | W | `/activities/{activityId}` | n/a | The same view as E03, server-rendered for sharing and SEO. "Request to book" asks the visitor to sign in. |
| P03 | Public club page | anon | W | `/clubs/{clubId}` | n/a | The same view as E06, server-rendered. |
| A01 | Welcome | anon | N | n/a | `/(auth)/welcome` | Language picker and the sign-in or register choice. |
| A02 | Sign in | anon | W N | `/sign-in` | `/(auth)/sign-in` | `client: web` or `native`. Handles the `INVALID_CREDENTIALS`, `ACCOUNT_SUSPENDED` and `RATE_LIMITED` (Retry-After) errors. |
| A03 | Register | anon | W N | `/register` | `/(auth)/register` | Explorer or club account, plus date of birth. Clients pre-check the 18+ rule; the server's `AGE_REQUIREMENT_NOT_MET` is authoritative. |
| A04 | Forgot password | anon | W N | `/forgot-password` | `/(auth)/forgot-password` | The response is identical whether or not the email exists (BR-ACC-6). |
| A05 | Reset password | anon | W (N via link) | `/reset-password?token=` | n/a ⚠ | The link always opens the web page. Native universal links are a gap (G-09). |
| A06 | Interests onboarding | E | W N | `/onboarding/interests` | `/(onboarding)/interests` | Up to 20 categories (BR-ACC-10). It can be skipped. |
| A07 | Accept manager invitation | C | W (N via link) | `/club-invitations/accept?token=` | n/a ⚠ | Only a club account whose email matches can accept (BR-CLB-3). |
| A08 | Session expired | all | W N | dialog | modal | Shown on 401, a failed refresh, or the `session.revoked` event. Unsaved form drafts are kept. |
| A09 | Pending deletion | E C | W N | `/account/pending-deletion` | `/(restricted)/pending-deletion` | A restricted session: cancel the deletion, sign out, manage sessions. Every other route answers 403 `ACCOUNT_PENDING_DELETION`. |

## 2. Explorer

| ID | Screen | Role | Platform | Web route | Native route | Notes |
|---|---|---|---|---|---|---|
| E01 | Discover | E | W N | `/discover` | `/(explorer)/(tabs)/discover` | Recommendations, category chips, a few date chips, and "More filters" (UX law 2). |
| E02 | Search and filters | anon E | W N | `/discover/search?q=&…` | `/(explorer)/search` | Text, category, location radius, date window, price, free, and has-availability. The filters live in the URL on web. |
| E03 | Activity detail | anon E | W N | `/activities/{activityId}` | `/activity/[activityId]` | At most five facts above the fold (UX law 4). Shows the upcoming sessions with seats left. |
| E04 | Request booking (sheet) | E | W N | sheet over E03 | form sheet | An optional note and "What happens next: the club reviews your request". Offers the waitlist when the session is full (`SESSION_FULL`). Sends an Idempotency-Key. |
| E05 | Club search | anon E | W N | `/clubs` | `/(explorer)/clubs` | |
| E06 | Club profile | anon E | W N | `/clubs/{clubId}` | `/club/[clubId]` | Tabs: About, Activities, Posts, Reviews. Actions: Follow, Mute, Join or Request to join (follows `membershipMode`), Message. |
| E07 | My bookings | E | W N | `/bookings` | `/(explorer)/(tabs)/bookings` | Tabs: Upcoming (opens first, UX law 12), Past and Waitlist. |
| E08 | Booking detail | E | W N | `/bookings/{bookingId}` | `/booking/[bookingId]` | A status timeline using the 5 backend states, cancel, add to calendar (`.ics`), and leave a review once attended. |
| E09 | Ticket | E | W N | `/bookings/{bookingId}/ticket` | `/booking/[bookingId]/ticket` | Only for approved bookings (BR-BKG-10). Shows `ticketCode` as text and as a QR code (FD-11). |
| E10 | Waitlist offer | E | W N | `/waitlist/{entryId}` | `/waitlist/[entryId]` | Accept or decline, with a countdown to `offerExpiresAt`. `OFFER_EXPIRED` has its own end state. |
| E11 | Community feed | E C | W N | `/community` | `/(explorer)/(tabs)/community` | A stories rail and posts. Like and unlike are optimistic. |
| E12 | Post detail | E C | W N | `/posts/{postId}` | `/post/[postId]` | Comments. Edit, delete and moderate follow `viewer.canEdit`, `canDelete` and `canModerate`. |
| E13 | Post composer | E C | W N | dialog | modal | Media upload with moderation status. Media is fixed once the post is published. |
| E14 | Stories viewer and composer | E C | W N | overlay | full-screen modal | Native swipe gestures. Web has keyboard arrows plus pause. |
| E15 | People search | E | W N | `/people` | `/(explorer)/people` | Hidden from club accounts. |
| E16 | Person profile | E | W N | `/people/{userId}` | `/person/[userId]` | Follow, message, block, report, mutual connections, posts. |
| E17 | Connections | E | W N | `/people/{userId}/connections?tab=` | `/person/[userId]/connections` | Followers, following and friends (friends on your own profile only). |
| E18 | Inbox | E C | W N | `/messages` | `/(explorer)/(tabs)/messages` | A club uses its inbox through `asClubId` (C18). Shows unread badges. |
| E19 | Conversation | E C | W N | `/messages/{conversationId}` | `/conversation/[conversationId]` | Realtime messages and read receipts. A conversation with `canSend: false` is read-only. Messages are reportable. |
| E20 | Notifications | E C A | W N | `/notifications` | `/notifications` | Deep links from `data` ids. Text is localized from `type` (G-03). |
| E21 | My reviews | E | W N | `/me/reviews` | `/me/reviews` | |
| E22 | My profile | E | W N | `/me` | `/(explorer)/(tabs)/profile` | Last tab (UX law 12). |
| E23 | Edit profile | E C | W N | `/me/edit` | `/me/edit` | Avatar upload, phone, city, location. Pending and rejected avatars stay visible to the owner (BR-MED-3). |
| E24 | Settings | E C A | W N | `/settings` | `/settings` | Language, appearance (light, dark or system), reduce transparency, interests. Stored on the device (G-06). |
| E25 | Sign-in and security | E C A | W N | `/settings/security` | `/settings/security` | Sessions, revoke, revoke others, change password, sign out. |
| E26 | Blocked people | E | W N | `/settings/blocked` | `/settings/blocked` | |
| E27 | Report (sheet) | E C | W N | sheet | sheet | Reusable for each target type: user, post, comment, story, message, club, activity, review or media. |
| E28 | Delete account | E C | W N | `/settings/delete-account` | `/settings/delete-account` | Needs the password. Shows the grace period. A club owner with future approved bookings is refused (`OWNS_CLUBS`, BR-ACC-9). |
| E29 | Media status | E C | W N | sheet | sheet | Pending, approved, rejected or failed. Rejected media can be appealed or deleted. Shows the appeal status. |
| E30 | Push permission | E C | N | n/a | system prompt plus `/settings/notifications` ⚠ | Registers the device after permission is granted and unregisters it at sign-out. Blocked on Q-11 and a development build. |

## 3. Club (all clubs are Pro; there is no plan UI)

The `[permission]` column lists what the backend checks. The UI hides actions the viewer lacks, using `ClubView.viewer.permissions`.

| ID | Screen | Permission | Platform | Web route (`/club/{clubId}/…`) | Native route | Notes |
|---|---|---|---|---|---|---|
| C01 | Register a club | club account | W N | `/club/new` | `/(club)/new` | Name, slug, description, contact details. |
| C02 | My clubs and switcher | staff | W N | `/club` | `/(club)/switch` | Lists the clubs where the account is owner or manager. |
| C03 | Dashboard | staff | W N | `/club/{clubId}` | `/(club)/(tabs)/dashboard` | ⚠ G-04: the request queue and today's sessions are built from other list calls. Verification and subscription are shown as separate badges (BR-CLB-5). |
| C04 | Verification | owner | W N | `…/verification` | `/(club)/verification` | Upload documents (private), submit, answer an information request. Shows status: unverified, pending, needs_info, verified or rejected. |
| C05 | Club profile editor | `club.profile` | W N | `…/profile` | `/(club)/profile` | Logo and cover with moderation status, contact details. |
| C06 | Locations | `club.profile` | W N | `…/locations` | `/(club)/locations` | Create, edit and archive locations. |
| C07 | Activities | `activities.manage` | W N | `…/activities` | `/(club)/(tabs)/activities` | Tabs: Drafts, Published, Unpublished. Shows the admin lock (`management.unpublishedByAdmin`). |
| C08 | Activity editor | `activities.manage` | W N | `…/activities/new`, `…/activities/{id}/edit` | `/(club)/activity/[id]/edit` | Cover, category, location, price as information only, default capacity. Publishing is blocked with `CLUB_NOT_VERIFIED` or `ACTIVITY_INCOMPLETE`, and the reason is explained inline. |
| C09 | Schedule | `activities.manage` | W N | `…/activities/{id}/schedule` | `/(club)/activity/[id]/schedule` | One-off sessions and weekly or daily series. Cancel a session with a reason. Publish and unpublish. Times are shown in the venue's timezone. |
| C10 | Booking requests | `bookings.manage` | W N | `…/bookings?status=pending` | `/(club)/(tabs)/requests` | Approve and reject sit inside each row (UX law 10). Shows held seats (pending + approved) and free seats. A pending request already holds its seat (BR-BKG-2), so approving never fails on capacity; rejecting frees a seat for the waitlist. Phone numbers appear only on approved bookings (BR-BKG-9). |
| C11 | Session roster | `bookings.manage` | W N | `…/sessions/{sessionId}` | `/(club)/session/[sessionId]` | Attendance (present, absent, excused), live checked-in count, find by name, ticket check-in (typed on both; camera QR scan on native), announcement. |
| C12 | Session waitlist | `bookings.manage` | W N | `…/sessions/{sessionId}/waitlist` | `/(club)/session/[sessionId]/waitlist` | Offer a spot, remove an entry. |
| C13 | Broadcast | `messaging` | W N | sheet on C09 or C11 | sheet | Sends a message to an activity's participants. Sends an Idempotency-Key. |
| C14 | Members | `community.moderate` | W N | `…/members` | `/(club)/members` | Pending requests, approve or reject, remove members. |
| C15 | Community management | `community.moderate` | W N | `…/community` | `/(club)/community` | Club posts and stories, pin (limit `PIN_LIMIT_REACHED`), hide and unhide. |
| C16 | Community reports | `community.moderate` | W N | `…/reports` | `/(club)/reports` | Resolve or escalate to admins. |
| C17 | Followers and audience | `analytics.view` | W N | `…/audience` | `/(club)/audience` | |
| C18 | Club inbox | `messaging` | W N | `…/messages` | `/(club)/(tabs)/inbox` | Reuses E18 and E19 with `asClubId`. |
| C19 | Campaigns | `campaigns.manage` | W N | `…/campaigns` | `/(club)/campaigns` | History and status: draft, scheduled, sending, sent, cancelled or failed. |
| C20 | Campaign composer | `campaigns.manage` | W N | `…/campaigns/new`, `…/campaigns/{id}` | `/(club)/campaign/[id]` | Type, audience, schedule, send. Needs an active subscription (`SUBSCRIPTION_REQUIRED`), but there is no upsell. |
| C21 | Reviews | `community.moderate` to reply | W N | `…/reviews` | `/(club)/reviews` | Reply to reviews. |
| C22 | Analytics | `analytics.view` | W N | `…/analytics` | `/(club)/analytics` | Overview, bookings, activities, participants, followers, with a date range. Tablet and desktop get dense charts. |
| C23 | Exports | `exports.download` | W (N share sheet) | `…/exports` | `/(club)/exports` | CSV downloads. The phone column also needs `bookings.manage` (Q-59). |
| C24 | Team | owner | W N | `…/team` | `/(club)/team` | Managers, permission matrix, invitations. |
| C25 | Subscription | owner | W N | `…/subscription` | `/(club)/subscription` | Read-only status (inactive, active, past_due, canceled). No pricing, upgrade or billing (Q-07). |
| C26 | Club settings | `club.profile` | W N | `…/settings` | `/(club)/settings` | Membership mode: open or approval. |
| C27 | Sessions (week) | `bookings.manage` or `activities.manage` | W | `…/sessions` | (C03 shows today and tomorrow) | Seven days of sessions across activities with live bookings, check-ins, pending requests and waitlist; previous and next week (UI-UX plan P3.4). |

## 4. Admin (internal, web only: proposed FD-03)

Desktop and tablet get dense tables, and narrow screens get stacked rows. Each admin route checks `accountType === 'admin'` for the UX, and the API enforces BR-ADM-1.

| ID | Screen | Web route (`/admin/…`) | Notes |
|---|---|---|---|
| AD01 | Platform dashboard | `/admin` | Queue counts (reports, open and escalated moderation, verification), totals, and stats for a date range. |
| AD02 | Users | `/admin/users` | Filters: account type, status, search. |
| AD03 | User detail | `/admin/users/{userId}` | Suspend or restore with a reason. An admin cannot be suspended (`CANNOT_SUSPEND_ADMIN`). |
| AD04 | Clubs | `/admin/clubs` | |
| AD05 | Club detail | `/admin/clubs/{clubId}` | Suspend, restore, set subscription status. Verification and subscription are shown separately. |
| AD06 | Activities | `/admin/activities` | Unpublish with a reason. ⚠ G-01: there is no admin detail view of an unpublished activity. |
| AD07 | Verification queue | `/admin/verification` | |
| AD08 | Verification review | `/admin/verification/{requestId}` | Short-lived document links; every view is audit-logged. Approve, reject, or request more information. |
| AD09 | Moderation queue | `/admin/moderation?kind=&status=` | Initial, appeal and escalated cases. |
| AD10 | Moderation case | `/admin/moderation/{caseId}` | Approve, reject or escalate, with a media preview. |
| AD11 | Reports queue | `/admin/reports` | |
| AD12 | Report detail | `/admin/reports/{reportId}` | Dismiss, or remove the content. |
| AD13 | Campaign monitoring | `/admin/campaigns` | |
| AD14 | Subscription monitoring | `/admin/subscriptions` | |
| AD15 | Audit log | `/admin/audit-logs` | Read-only. |

## 5. Cross-cutting and development-only

| ID | Screen | Platform | Notes |
|---|---|---|---|
| X01 | Offline, API unreachable, maintenance | W N | Polls `health.ready` when the network is back. |
| X02 | Not found, forbidden, error boundary | W N | Maps 404, 403 and 500 to localized states. A 404 never says whether the resource exists. |
| X03 | Component gallery | W (`/dev/gallery`), N (`/dev/gallery`) | Development builds only. Shows glass and opaque materials, themes, RTL, states. Excluded from production builds. |
