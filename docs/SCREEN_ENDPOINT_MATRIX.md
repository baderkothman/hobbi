# Screen → Feature → Endpoint Matrix

Status: **Approved 2026-12-24** (decisions FD-01 to FD-14 in [DECISIONS.md](DECISIONS.md) Part C).

- Screen IDs come from [SCREEN_INVENTORY.md](SCREEN_INVENTORY.md).
- Operations are named by OpenAPI `operationId`. Paths, roles and errors are in `apps/api/openapi.json` and [FEATURE_ENDPOINT_MATRIX.md](FEATURE_ENDPOINT_MATRIX.md).
- Realtime events are listed in [WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md).

**Phase 3 (2026-12-24):** the screens marked **Built** below are done.

**Phase 4, J1 web slice (2026-12-24):** the screens of journey J1 (discover → request → approve → ticket → check-in → review) are **Built W** or **Partial W** on the web; on native, the explorer half of J1 plus C10 and C11 are built (club setup is web-only so far); see FRONTEND_TEST_RESULTS for what was verified. **J2 (waitlist offer):** E10 and E20 are built on web and native. **J3 (club onboarding):** A03 and the club setup screens are built on web and native; J3 runs end to end on both. Native uses the account's first club (C02, the switcher, is not built). **J4 (session day):** C10–C12 are built on web and native. **J5 (community and messaging):** E06, E11–E13, E16 (minimal), E18, E19, C14 and C18 on web and native; stories (E14), people search (E15), connections (E17), broadcast (C13) and community management (C15–C17) are not built; block and report belong to J7. **J6 (moderation and appeal):** AD09 and AD10 on web (admin is web-only, FD-03), E29 on web and native. **J8 (account lifecycle):** E28 on web and native; A09 and the suspension sign-out verified on both. **J7 (safety):** E27 report, block on E16, E26 and C16 on web and native; AD11 and AD12 on web. **Admin console (2026-12-26):** AD01–AD06 and AD13–AD15 on web (FD-03). **Club management, web (2026-12-26):** C02, C05, C13, C15, C17, C19–C26, and on native the same day (from the club dashboard). **Explorer profile and social, web (2026-12-26):** E05, E14, E15, E17, E21–E23, A06. **Recovery and invitations, web:** A04, A05, A07. **Native explorer screens (2026-12-26):** E05, E14, E15, E17, E21–E23, A06, A04; the explorer's fifth tab is now Profile, with Settings inside it. `/{lang}` opens Discover. After sign-in, `/home` sends explorers to Discover, admins to the verification queue, and club accounts to their remembered or first club (or `/club/new`). `W` = web, `N` = native.

**Coverage:**

- All **193 operations** map to at least one screen or to a named system consumer (§6).
- Run `node scripts/check-screen-matrix.mjs` to confirm it. The script fails when an operation is missing from this file. Wiring it into CI is part of Phase 3.
- **Implementation status:** per row below. `⚠` marks a row that is partly blocked by a gap in [FRONTEND_API_GAPS.md](FRONTEND_API_GAPS.md).

## 1. Public and authentication

| Screen | Feature | Operations | Realtime | Status |
|---|---|---|---|---|
| P01 Public home | Browse categories and activities | `discovery.listCategories`, `discovery.searchActivities` | n/a | **Built W** (server-rendered per request at `/{lang}` from anonymous data, FD-02: hero, categories, upcoming activities with free seats; canonical and language alternates; renders without the lists if the API is down; signed-in accounts go to `/home`) |
| P02 Public activity | Public activity details | `discovery.getActivity`, `discovery.listActivitySessions`, `reviews.listForClub` | n/a | **Built W** (the activity is fetched anonymously on the server, seeded into E03's query as stale data, and refetched in the browser for signed-in viewers; title, description, Open Graph, canonical and language alternates) |
| P03 Public club | Public club details | `discovery.getClub`, `activities.listForClub`, `clubs.listLocations`, `reviews.listForClub` | n/a | **Built W** (as P02, for E06's club query) |
| A02 Sign in | Login | `auth.login`, `accounts.getMe` | connect after sign-in | **Built W N** (Phase 3) |
| A03 Register | Account registration (18+) | `auth.register` | n/a | **Built W N** (Phase 4 J3; 18+ checked by the form for feedback and by the API; on iOS the native form is not automated, see FRONTEND_TEST_RESULTS) |
| A04 Forgot password | Password reset request | `auth.requestPasswordReset` | n/a | **Built W N** (linked from sign-in; the same answer for any email, BR-ACC-6); N: from sign-in; the link opens the web page (G-09) |
| A05 Reset password | Password reset | `auth.resetPassword` | n/a | **Built W** (from the emailed link; then sign-in with the "password changed" notice) ⚠ G-09 (native opens the web page) |
| A06 Interests | Interests onboarding | `discovery.listCategories`, `accounts.replaceInterests` | n/a | **Built W N** (after an explorer registers, and from E22; up to 20; skippable); N: from Profile (not shown after native registration yet) |
| A07 Accept invitation | Manager invitations | `clubs.acceptManagerInvitation` | n/a | **Built W** (a signed-out visitor signs in and returns to the link with its token) ⚠ G-09 (native opens the web page) |
| A08 Session expired | Session handling | `auth.refreshToken` (native, single-flight) | `session.revoked` | **Built W N** (W dialog; N returns to welcome with notice). A `session.revoked` that is not an expiry signs out with its reason (W: the sign-in notice; N: a suspension notice), verified in J8 |
| A09 Pending deletion | Restricted session | `accounts.getMe`, `accounts.cancelDeletion`, `auth.logout` | n/a | **Built W N**, exercised end to end in J8 (request, restricted routing, keep) |

## 2. Explorer

| Screen | Feature | Operations | Realtime | Status |
|---|---|---|---|---|
| E01 Discover | Recommendations, categories | `discovery.listRecommendedActivities`, `discovery.listCategories`, `discovery.searchActivities`, `bookings.participation` (the explorer's own state on each card) | n/a | **Built W N** (Phase 4 J1) |
| E02 Search | Search, location and advanced filters | `discovery.searchActivities`, `discovery.listCategories` | n/a | **Built W N**: text, category, date, free, availability, and "Near me" (browser or device position, rounded to about 1 km, 25 km radius); a typed place still needs geocoding ⚠ G-17 |
| E03 Activity detail | Activity and club information | `discovery.getActivity`, `discovery.listActivitySessions`, `reviews.listForClub`, `bookings.participation` (one state, one next action); web also `discovery.getClub`, `social.followClub`, `social.unfollowClub` (club card) | n/a | **Built W N**: activity, sessions, and the club's latest reviews with its reply (all in the club's Reviews tab). Web (Stitch E03): club card with description and Follow |
| E04 Request booking | Booking requests, waitlist join | `bookings.create`, `waitlists.join` | n/a | **Built W N** (Idempotency-Key; waitlist on a full session) |
| E05 Club search | Club discovery | `discovery.searchClubs` | n/a | **Built W N** (`/clubs`: name, category, verified only; open to visitors; linked from Discover); N: from Discover (name, category chips, verified only) |
| E06 Club profile | Club profile, follow, mute, membership, message | `discovery.getClub`, `activities.listForClub`, `clubs.listLocations`, `community.listClubPosts`, `reviews.listForClub`, `social.followClub`, `social.unfollowClub`, `social.updateClubFollow`, `community.requestMembership`, `community.withdrawMembershipRequest`, `messaging.openConversation` | n/a | **Built W N**: about, activities, posts, reviews (summary and the club's replies); follow, mute, join or request (by `membershipMode`), withdraw, leave, message; club accounts get no controls |
| E07 My bookings | Booking history, waitlists | `bookings.listMine`, `waitlists.listMine` | `notification.created` → invalidate | **Built W N** |
| E08 Booking detail | Status, cancellation, calendar, review | `bookings.get`, `bookings.cancel`, `bookings.exportCalendarEvent`, `reviews.create` | `notification.created` (`booking.*`) | **Built W N**: status, timeline, cancel, ticket, review, the club's announcements for the session (from notifications, G-10 interim), and the calendar file (web download; iOS share sheet; Android saved to a chosen folder) ⚠ G-10, G-18 |
| E09 Ticket | Digital ticket | `bookings.getTicket`, `bookings.exportCalendarEvent` | n/a | **Built W N** (QR drawn as SVG, opaque surface). Native: Add to calendar (the E08 call; not on the offline copy) and Directions (maps search for the venue) |
| E10 Waitlist offer | Offers, acceptance, expiry, leaving | `waitlists.acceptOffer`, `waitlists.declineOffer`, `waitlists.removeEntry`, `waitlists.listMine` | `notification.created` (`waitlist.*`) | **Built W N** (Phase 4 J2) ⚠ G-19 (loaded from `waitlists.listMine`), G-20 (no expiring reminder is sent) |
| E11 Feed | Feed, stories, reactions | `community.getFeed`, `community.listStoryFeed`, `community.likePost`, `community.unlikePost` | n/a | **Built W N**: feed with optimistic likes and the stories rail (E14) |
| E12 Post detail | Post and comments | `community.getPost`, `community.listComments`, `community.createComment`, `community.deleteComment`, `community.updatePost`, `community.deletePost` | n/a | **Built W N**: comments, delete per `viewer`; edit and moderate not yet |
| E13 Composer | Posts and media upload | `community.createPost`, `media.initiateUpload`, `media.completeUpload`, `media.get` | n/a | **Built W N**: text, visibility, up to 10 images (each in review until approved, shown with its status); video not yet |
| E14 Stories | Publish and view stories | `community.createStory`, `community.deleteStory`, `community.listStoryFeed`, `media.initiateUpload`, `media.completeUpload` | n/a | **Built W N** (rail on the feed grouped by person or club; viewer with previous/next, arrow keys, pause, auto-advance; add and delete your own; clubs post from C15); N: rail on the feed, full-screen viewer (tap sides, auto-advance with pause), add and delete your own |
| E15 People search | People discovery | `social.searchPeople` | n/a | **Built W N** (from 2 characters; linked from the feed); N: from the feed |
| E16 Person profile | Profile, follow, block, message | `social.getPerson`, `community.listPersonPosts`, `social.followPerson`, `social.unfollowPerson`, `social.listMutualConnections`, `safety.blockPerson`, `messaging.openConversation` | n/a | **Built W N**: name, bio, counts (open E17), follow, message, block (then E26), report, and the person's posts visible to you |
| E17 Connections | Followers, following, friends | `social.listFollowers`, `social.listFollowing`, `social.listFriends` | n/a | **Built W N** (followers; following people or clubs; friends on your own profile only); N: from E16's counts and from Profile |
| E18 Inbox | Conversation list, unread counts | `messaging.listConversations`, `messaging.getUnreadCount` | `message.created`, `conversation.updated`, `unread.counts` | **Built W N** (realtime, unread counts) |
| E19 Conversation | Messages, read receipts, mute | `messaging.getConversation`, `messaging.listMessages`, `messaging.sendMessage`, `messaging.markConversationRead`, `messaging.muteConversation`, `messaging.unmuteConversation` | `message.created`, `message.removed`, `conversation.read` | **Built W N**: realtime delivery, read receipts, optimistic sends with retry, read-only threads; reporting the other side's messages (W: a flag button; N: long-press or the accessibility action) |
| E20 Notifications | Notifications and reminders | `notifications.list`, `notifications.markRead`, `notifications.markAllRead`, `notifications.delete` | `notification.created`, `unread.counts` | **Built W N** (titles localized by type; deep links to E08, E10, E03; header bell with the realtime unread count). Push stays blocked (Q-11). |
| E21 My reviews | Review history | `reviews.listMine` | n/a | **Built W N** (with the club's reply); N: from Profile |
| E22 My profile | Own profile | `accounts.getMe`, `community.listPersonPosts` | n/a | **Built W N** (the Profile item; counts, interests, posts, links to E17, E21, E23, A06); N: the explorer's last tab; Settings (E24) opens from it, since five tabs is the iOS limit |
| E23 Edit profile | Profile and avatar | `accounts.updateMe`, `media.initiateUpload`, `media.completeUpload`, `media.get` | n/a | **Built W N** (name, username, bio, phone, city, avatar; location from \"Use my current location\" (rounded to about 100 m) or removed; no map picker); N: the bio's return key closes the keyboard; location as on web (expo-location) |
| E24 Settings | Preferences, interests | `accounts.replaceInterests`, `discovery.listCategories` | n/a | **Partly built W N**: language and appearance (transparency was removed by FD-15); interests in Phase 4 ⚠ G-06 |
| E25 Security | Sessions, password, sign out | `auth.listSessions`, `auth.revokeSession`, `auth.revokeOtherSessions`, `auth.changePassword`, `auth.logout` | `session.revoked` | **Built W**; **N** without change password |
| E26 Blocked people | Blocking | `safety.listBlocks`, `safety.unblockPerson` | n/a | **Built W N** |
| E27 Report | Reporting | `safety.createReport` | n/a | **Built W N**: for people, posts, comments, messages, clubs and activities (N: a modal screen); reasons, details required for "other" |
| E28 Delete account | Account deletion | `accounts.requestDeletion`, `accounts.cancelDeletion` | `session.revoked` | **Built W N**: a card on E25; password, confirmation, then A09; refusals (wrong password, `OWNS_CLUBS`) shown inline |
| E29 Media status | Moderation state, appeals | `media.get`, `media.createAppeal`, `media.delete` | `notification.created` (`moderation.decided`) | **Built W N**: status, one appeal, appeal state, delete; reached from the `moderation.decided` notification (no list of own uploads, G-02) |
| E30 Push permission | Push devices | `notifications.registerPushDevice`, `notifications.unregisterPushDevice` | n/a | Blocked: Q-11 and a development build |

## 3. Club

| Screen | Feature | Operations | Realtime | Status |
|---|---|---|---|---|
| C01 Register club | Club registration | `clubs.register` | n/a | **Built W N** (native: name only; details later in C05) |
| C02 My clubs | Club switcher | `clubs.listMine` | n/a | **Built W N** (the sidebar switcher, shown with more than one club, opens the chosen club; verified with a manager of two clubs in the A07 test; native still uses the first club); N: the dashboard shows the clubs as chips when there is more than one; the choice is remembered on the device |
| C03 Dashboard | Club dashboard | `clubs.getDashboard`, `analytics.getClubOverview`, `bookings.listForClub` (pending, first page), `activities.listClubSessions` (Today); web also `bookings.approve`, `bookings.reject` ("Needs your decision") | `notification.created` (`booking.requested`) | **Built W N**: verification and subscription badges, setup checklist, and the last 30 days (requests, fill rate, participants, followers) for staff with `analytics.view`; per-day booking and session sections still wait on G-04 (interim totals from `analytics.getClubOverview`) ⚠ G-04 |
| C04 Verification | Verification submission and status | `verification.getStatus`, `verification.submit`, `verification.respondToInfoRequest`, `media.initiateUpload`, `media.completeUpload` | `notification.created` (`verification.decided`) | **Built W N** (native: photo or PDF upload, needs-info answer) |
| C05 Profile editor | Profile, contact details, logo, cover | `discovery.getClub`, `clubs.updateProfile`, `media.initiateUpload`, `media.completeUpload`, `media.get` | n/a | **Built W N** (name, description, contacts, website, logo and cover; empty fields clear); N: from the dashboard |
| C06 Locations | Locations | `clubs.listLocations`, `clubs.createLocation`, `clubs.updateLocation`, `clubs.archiveLocation` | n/a | **Built W N**: list, create, edit, archive; coordinates typed or from the browser/device position (no geocoding) ⚠ G-17 |
| C07 Activities | Activity management | `activities.listForClub` | n/a | **Built W N** |
| C08 Activity editor | Create and edit drafts | `activities.create`, `activities.update`, `activities.deleteDraft`, `discovery.getActivity`, `discovery.listCategories`, `clubs.listLocations`, `media.initiateUpload`, `media.completeUpload` | n/a | **Built W N** (native: no cover image yet) |
| C09 Schedule | Sessions, recurring series, publishing | `discovery.listActivitySessions`, `activities.createSession`, `activities.updateSession`, `activities.cancelSession`, `activities.listSeries`, `activities.createSeries`, `activities.updateSeries`, `activities.endSeries`, `activities.publish`, `activities.unpublish` | n/a | **Built W N**: add, edit (time, capacity) and cancel sessions; weekly series added, edited and ended; publish and unpublish. Native edits a series' days and start time (web also its duration and end date) |
| C10 Booking requests | Approve, reject, cancel | `bookings.listForClub`, `bookings.get`, `bookings.approve`, `bookings.reject`, `bookings.cancel` | `notification.created` (`booking.requested`, `booking.cancelled`) | **Built W N** (Phase 4 J4): approve, reject, club-side cancel with a required reason, filter by session (web shows the session's held and free seats); native uses the first club (no C02) |
| C11 Session roster | Participants, attendance, check-in, announcements | `attendance.listParticipants`, `attendance.recordAttendance`, `attendance.checkInByTicket`, `attendance.sendAnnouncement` | n/a | **Built W N**: participants, attendance, check-in by ticket code, announcements, links to the session's requests and waitlist |
| C27 Sessions | Every session across activities, by week, with live counts | `activities.listClubSessions` | n/a | **Built W** (UI-UX plan P3.4); native shows today and tomorrow on C03 |
| C12 Session waitlist | Waitlist management, spot offers | `waitlists.listForSession`, `waitlists.offerSpot`, `waitlists.removeEntry` | n/a | **Built W N**: waiting/offered/all, offer a free seat (shown only while one is free), remove an entry |
| C13 Broadcast | Participant broadcasts | `messaging.broadcastToParticipants` | `message.created` | **Built W N** (from an activity's schedule: the whole activity or one session); N: from the dashboard, the whole activity (no per-session choice yet) |
| C14 Members | Membership requests and members | `community.listMembershipRequests`, `community.approveMembershipRequest`, `community.rejectMembershipRequest`, `community.listMembers`, `community.removeMember` | `notification.created` (`membership.requested`) | **Built W N**: requests to join (approve, reject), members (remove) |
| C15 Community | Posts, stories, pinning, moderation | `community.listClubPosts`, `community.createPost`, `community.pinPost`, `community.unpinPost`, `community.hidePost`, `community.unhidePost`, `community.createStory`, `community.deleteStory` | n/a | **Built W N** (post as the club, pin up to 3, hide and show again; club stories published from a club upload, listed from the story feed and deletable); N: post as the club, pin, hide and show again, a club story |
| C16 Community reports | Club report handling | `safety.listClubReports`, `safety.resolveClubReport`, `safety.escalateReport` | n/a | **Built W N**: by status, oldest first; hide (posts, comments, stories), dismiss, escalate; escalated stays read-only; reporters never shown. Only posts link to the content (G-23) |
| C17 Audience | Followers and insights | `social.listClubFollowers`, `analytics.getFollowerStats` | n/a | **Built W N** (followers list; total, muted and new in 30 days); N |
| C18 Club inbox | Club messaging | `messaging.listConversations` (`asClubId`), `messaging.getUnreadCount`, plus every E19 operation | `message.created`, `unread.counts` (club inbox) | **Built W N** (sent as the club; native uses the first club) |
| C19 Campaigns | Campaign history | `campaigns.listForClub`, `campaigns.get` | n/a | **Built W N** (status tabs); N |
| C20 Campaign composer | Create, schedule, send, cancel | `campaigns.create`, `campaigns.update`, `campaigns.deleteDraft`, `campaigns.send`, `campaigns.cancelScheduled` | n/a | **Built W N** (draft, edit, send now, schedule, cancel, delete; promotions to followers only; a session for reminders and session audiences); N: all types and audiences; a reminder or session audience picks an activity, then one of its upcoming sessions |
| C21 Reviews | Reviews and replies | `reviews.listForClub`, `reviews.upsertReply` | n/a | **Built W N** (rating summary and distribution; one editable reply with `community.moderate`); N |
| C22 Analytics | Club analytics | `analytics.getClubOverview`, `analytics.getBookingStats`, `analytics.getActivityStats`, `analytics.getParticipantStats`, `analytics.getFollowerStats` | n/a | **Built W N** (overview, participants, bookings by day, by activity; UTC date range). Rates are tiles and tables; no charts yet; N: 7, 30 or 90 days; overview and per activity |
| C23 Exports | CSV exports | `exports.exportBookings`, `exports.exportParticipants`, `exports.exportFollowers` | n/a | **Built W N** (fetched with credentials and saved from a blob, since the API has its own host); N: on iOS a CSV file through the share sheet; on Android a CSV file saved to a folder the person picks (it opens in Documents); no new dependency |
| C24 Team | Managers, invitations, permissions | `clubs.listManagers`, `clubs.updateManagerPermissions`, `clubs.removeManager`, `clubs.inviteManager`, `clubs.listManagerInvitations`, `clubs.revokeManagerInvitation` | n/a | **Built W N** (permissions replaced as a set, remove, invite by email, revoke; acceptance is A07); N |
| C25 Subscription | Subscription status | `subscriptions.get` | n/a | **Built W N** (read-only; the Hobbi team records changes, Q-07); N |
| C26 Settings | Club settings | `clubs.getSettings`, `clubs.updateSettings` | n/a | **Built W N** (membership mode, saved on change); N |

## 4. Admin (web)

| Screen | Feature | Operations | Status |
|---|---|---|---|
| AD01 Dashboard | Platform dashboard and statistics | `admin.getDashboard`, `admin.getPlatformStats` | **Built W** (queues open their lists; totals; daily counts in UTC, last 30 days by default) |
| AD02 Users | User management | `admin.listUsers` | **Built W** (search, account type, status) |
| AD03 User detail | Suspension and restoration | `admin.getUser`, `admin.suspendUser`, `admin.restoreUser` | **Built W** (suspend and restore with a reason of at least 3 characters; club roles; audit log link) |
| AD04 Clubs | Club management | `admin.listClubs` | **Built W** (search, status, verification) |
| AD05 Club detail | Club suspension, subscription | `admin.getClub`, `admin.suspendClub`, `admin.restoreClub`, `subscriptions.setStatus` | **Built W** (suspend, restore, subscription set by hand with a note; links to its activities, campaigns and audit log). The current period end is not shown, because `AdminClubView` doesn't carry it |
| AD06 Activities | Activity management, unpublish | `admin.listActivities`, `admin.unpublishActivity` | **Built W** (status, search, locked-only, per club; unpublish with a reason) ⚠ G-01 interim: summary only, link to activity reports |
| AD07 Verification queue | Club verification | `admin.listVerificationRequests` | **Built W** |
| AD08 Verification review | Document review, decisions | `admin.getVerificationRequest`, `admin.approveVerification`, `admin.rejectVerification`, `admin.requestVerificationInfo` | **Built W** |
| AD09 Moderation queue | Media moderation, appeals | `admin.listModerationCases` | **Built W**: new uploads or appeals, by status, oldest first |
| AD10 Moderation case | Approve, reject, escalate | `admin.getModerationCase`, `admin.approveModerationCase`, `admin.rejectModerationCase`, `admin.escalateModerationCase` | **Built W**: preview, appeal statement, approve, reject with reason, escalate with note |
| AD11 Reports | Safety reports | `admin.listReports` | **Built W**: the queue (escalated plus open reports outside any club), by status and target type |
| AD12 Report detail | Resolution, content removal | `admin.getReport`, `admin.dismissReport`, `admin.removeReportedContent` | **Built W**: reporter (admin only), the target as it is now, dismiss with a note, remove (or suspend a person or club) with a reason and an optional author suspension |
| AD13 Campaign monitoring | Campaign monitoring | `admin.listCampaigns` | **Built W** (status, per club; read-only) |
| AD14 Subscription monitoring | Subscription monitoring | `subscriptions.listAll` | **Built W** (status; each row opens AD05) |
| AD15 Audit log | Audit logs | `admin.listAuditLogs` | **Built W** (filters: action, target type, target id, actor; metadata on demand) |

## 5. Cross-cutting

| Screen | Operations | Notes |
|---|---|---|
| X01 Offline / API unreachable | `health.ready` | Polled only while the app is in the offline state. |
| X03 Component gallery | none | Fixtures only, development builds only. **Built W N** |

## 6. System consumers (no dedicated screen)

| Operation | Consumer |
|---|---|
| `health.live` | Not used by the clients. It is the deployment liveness probe. |
| `auth.refreshToken` | The native API layer: single-flight refresh on 401, before the socket reconnects (FRONTEND_ARCHITECTURE §4.3). |
| `accounts.getMe` | The session bootstrap for both apps: role shell selection, a restricted session, the profile. |
