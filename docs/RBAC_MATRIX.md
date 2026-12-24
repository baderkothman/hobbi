# RBAC Matrix

Status: **Phase 1 draft, awaiting approval** (2026-12-23). The design is in DECISIONS D-003. Rules are enforced by deny-by-default policies, and club-scoped checks always resolve the club **from the resource itself**.

## Roles

| Role | Source | Notes |
|---|---|---|
| Anonymous | no credentials | Public reads only. |
| Explorer | `users.account_type = 'explorer'`, `status = 'active'` | Free. Must be 18 or older. |
| Club account | `users.account_type = 'club'` | Acts on clubs only through `club_staff`. Cannot follow anyone or anything (BR-CLB-8). |
| Club owner | `club_staff.role = 'owner'` | Holds every club permission, plus the owner-only actions. |
| Club manager | `club_staff.role = 'manager'` | Only the permissions granted in `club_staff.permissions`. |
| Club member | `club_memberships.status = 'active'` | A community relationship for an explorer. It grants no management rights. |
| Admin | `users.account_type = 'admin'` | Internal. Created through the CLI seed only (Q-15). Every write is audit-logged. |

Suspended accounts cannot sign in, and every route returns 401 for them. A `pending_deletion` account **can still sign in**, but gets a restricted session: only `accounts.getMe`, `accounts.cancelDeletion`, `auth.logout` and the session-management operations are allowed, and every other route returns 403 `ACCOUNT_PENDING_DELETION`. Suspended clubs are treated as not found by everyone except their own staff and admins.

## Club staff permissions

Implemented in M3 by `ClubAccess.require()`, which re-reads the database on every request. A table-driven e2e test covers every club-scoped M3 route against seven roles.

| Permission | Grants |
|---|---|
| `club.profile` | Club profile, logo and cover, contact details, locations and settings |
| `activities.manage` | Activities, sessions and series: drafts, publishing and unpublishing |
| `bookings.manage` | Booking queue, approve, reject and cancel, waitlists, participants (**including phone numbers on approved bookings**, BR-BKG-9), attendance and announcements |
| `community.moderate` | Posting as the club, pinning and hiding posts, memberships, community reports and review replies |
| `messaging` | The club inbox, sending as the club, and broadcasts |
| `campaigns.manage` | Campaigns |
| `analytics.view` | Analytics, the follower list, and the dashboard analytics sections |
| `exports.download` | CSV exports, which contain personal data and are audit-logged |
| *(owner only)* | Managing staff and invitations, verification, and viewing the subscription |

`STAFF:any` means any owner or manager of the club. Owners hold every permission implicitly. Which permissions a manager has is proposed in Q-18.

## Access codes

| Code | Meaning |
|---|---|
| `PUBLIC` | No authentication needed. An authenticated caller may see more, such as staff seeing drafts, as noted. |
| `AUTH` | Any active signed-in account. |
| `EXPLORER` | Only active explorer accounts. |
| `CLUBACCT` | Only active club accounts. |
| `SELF` | The caller owns the resource, such as their own booking, post, media or notification. |
| `STAFF:<perm>` | The caller is staff of the club that owns the resource and holds `<perm>`. Owners pass automatically. |
| `OWNER` | The caller is the owner of the club that owns the resource. |
| `MEMBER` | The caller is an active member of the club's community. |
| `PARTICIPANT` | The caller is the user in the conversation, or staff with `messaging` for the club in it. |
| `ADMIN` | A platform admin. |

**Admins have no implicit access to club or user routes.** They act only through the `/v1/admin/*` operations, so every admin action is explicit and audited. Where an admin needs to see a resource, such as a verification document or the media in a moderation case, they use a dedicated admin endpoint.

When access is denied, the API returns 404 if the caller may not know the resource exists (D-003), and 403 otherwise.

## Per-operation access

### Authentication

| operationId | Access | Ownership / rule |
|---|---|---|
| `auth.register` | PUBLIC | accountType explorer\|club; 18+ (BR-ACC-2); rate-limited |
| `auth.login` | PUBLIC | client=web sets cookie; client=native returns tokens; rate-limited |
| `auth.refreshToken` | PUBLIC | valid refresh token required; rotation + reuse detection |
| `auth.logout` | AUTH | revokes current session/token family |
| `auth.listSessions` | AUTH | own sessions only |
| `auth.revokeSession` | AUTH | SELF: session must belong to caller |
| `auth.revokeOtherSessions` | AUTH | keeps current session |
| `auth.requestPasswordReset` | PUBLIC | uniform response (BR-ACC-6) |
| `auth.resetPassword` | PUBLIC | single-use token; revokes all sessions |
| `auth.changePassword` | AUTH | requires current password; revokes other sessions |

### Accounts

| operationId | Access | Ownership / rule |
|---|---|---|
| `accounts.getMe` | AUTH | own account incl. private fields (phone, DOB) |
| `accounts.updateMe` | AUTH | own profile; avatarMediaId must be caller-owned |
| `accounts.replaceInterests` | EXPLORER | active categories, max 20 |
| `accounts.requestDeletion` | AUTH (not admin) | password confirmation; BR-ACC-8/9; admin accounts get 403 (`AccountPolicy`); 409 `OWNS_CLUBS` while owning a club (Q-24) |
| `accounts.cancelDeletion` | AUTH | only during grace period (Q-08) |

### Discovery

| operationId | Access | Ownership / rule |
|---|---|---|
| `discovery.listCategories` | PUBLIC | — |
| `discovery.searchActivities` | PUBLIC | published, bookable clubs only; q, categoryId, lat/lng/radiusKm, from/to, priceMax, free, hasAvailability, clubId |
| `discovery.listRecommendedActivities` | EXPLORER | rule-based (D-015) |
| `discovery.getActivity` | PUBLIC | published only; drafts/unpublished visible to STAFF:activities.manage of owning club; else 404 |
| `discovery.listActivitySessions` | PUBLIC | public: future scheduled + availability; staff: all |
| `discovery.searchClubs` | PUBLIC | active clubs; q, categoryId, near, verifiedOnly |
| `discovery.getClub` | PUBLIC | suspended clubs 404 except to own staff (admins use admin.getClub) |

### Activities

| operationId | Access | Ownership / rule |
|---|---|---|
| `activities.create` | STAFF:activities.manage | — |
| `activities.listForClub` | PUBLIC | public: published only; staff: any status filter |
| `activities.update` | STAFF:activities.manage | club resolved from activity |
| `activities.deleteDraft` | STAFF:activities.manage | draft without bookings only (BR-ACT-4) |
| `activities.publish` | STAFF:activities.manage | verified + active subscription (BR-ACT-2) |
| `activities.unpublish` | STAFF:activities.manage | bookings kept (BR-ACT-3) |
| `activities.createSession` | STAFF:activities.manage | future only |
| `activities.updateSession` | STAFF:activities.manage | capacity >= reserved (BR-ACT-6); notifies on change (BR-ACT-7) |
| `activities.cancelSession` | STAFF:activities.manage | cascades bookings/waitlist (BR-ACT-8) |
| `activities.createSeries` | STAFF:activities.manage | generates sessions to 90-day horizon |
| `activities.listSeries` | STAFF:activities.manage | — |
| `activities.updateSeries` | STAFF:activities.manage | affects future sessions without bookings (BR-ACT-9) |
| `activities.endSeries` | STAFF:activities.manage | — |

### Bookings

| operationId | Access | Ownership / rule |
|---|---|---|
| `bookings.create` | EXPLORER | Idempotency-Key; capacity-safe (DATABASE_DESIGN §8) |
| `bookings.listMine` | EXPLORER | own bookings |
| `bookings.listForClub` | STAFF:bookings.manage | phone only on approved (BR-BKG-9) |
| `bookings.get` | SELF or STAFF:bookings.manage | explorer owner or staff of owning club |
| `bookings.approve` | STAFF:bookings.manage | pending only; issues ticket |
| `bookings.reject` | STAFF:bookings.manage | pending only; releases seat |
| `bookings.cancel` | SELF or STAFF:bookings.manage | BR-BKG-7; staff requires reason |
| `bookings.getTicket` | SELF | approved only |
| `bookings.exportCalendarEvent` | SELF | approved only; text/calendar |

### Waitlists

| operationId | Access | Ownership / rule |
|---|---|---|
| `waitlists.join` | EXPLORER | session full; no active booking (BR-WL-1) |
| `waitlists.listMine` | EXPLORER | includes position + offer expiry; ?sessionId filter |
| `waitlists.listForSession` | STAFF:bookings.manage | — |
| `waitlists.removeEntry` | SELF or STAFF:bookings.manage | self=left, staff=removed |
| `waitlists.offerSpot` | STAFF:bookings.manage | free seat required (BR-WL-4) |
| `waitlists.acceptOffer` | SELF | offered + not expired -> pending booking |
| `waitlists.declineOffer` | SELF | seat passes to next entry |

### Attendance

| operationId | Access | Ownership / rule |
|---|---|---|
| `attendance.listParticipants` | STAFF:bookings.manage | approved bookings; phone per BR-BKG-9 |
| `attendance.recordAttendance` | STAFF:bookings.manage | window per BR-ATT-2 |
| `attendance.checkInByTicket` | STAFF:bookings.manage | ticket must match session |
| `attendance.sendAnnouncement` | STAFF:bookings.manage | notification-only (BR-ATT-3) |

### Social

| operationId | Access | Ownership / rule |
|---|---|---|
| `social.searchPeople` | AUTH | excludes blocked/suspended; explorers only |
| `social.getPerson` | AUTH | 404 if blocked either way |
| `social.followPerson` | EXPLORER | not self, not blocked (BR-SOC-1) |
| `social.unfollowPerson` | EXPLORER | — |
| `social.followClub` | EXPLORER | club accounts cannot follow (BR-CLB-8) |
| `social.updateClubFollow` | EXPLORER | must already follow; body {muted} |
| `social.unfollowClub` | EXPLORER | — |
| `social.listFollowers` | AUTH | blocked users filtered |
| `social.listFollowing` | AUTH | ?type=person\|club |
| `social.listMutualConnections` | EXPLORER | — |
| `social.listFriends` | EXPLORER | mutual follows (Q-13) |
| `social.listClubFollowers` | STAFF:analytics.view | public profile fields only |

### Community

| operationId | Access | Ownership / rule |
|---|---|---|
| `community.getFeed` | AUTH | followed people/clubs (not muted) + member communities; visibility enforced |
| `community.createPost` | AUTH | as self; as club needs STAFF:community.moderate; in community needs MEMBER (BR-COM-1/3) |
| `community.getPost` | PUBLIC | visibility + block rules; else 404 |
| `community.updatePost` | SELF | author only |
| `community.deletePost` | SELF or STAFF:community.moderate | author, or staff of community club |
| `community.listPersonPosts` | AUTH | visibility enforced |
| `community.listClubPosts` | PUBLIC | pinned first; members-only posts need MEMBER; hidden shown to staff only |
| `community.likePost` | AUTH | post must be visible |
| `community.unlikePost` | AUTH | — |
| `community.listComments` | PUBLIC | inherits post visibility |
| `community.createComment` | AUTH | post visible; not blocked by author |
| `community.deleteComment` | SELF or STAFF:community.moderate | comment author, post author, or community staff (BR-COM-7) |
| `community.pinPost` | STAFF:community.moderate | community posts of own club |
| `community.unpinPost` | STAFF:community.moderate | — |
| `community.hidePost` | STAFF:community.moderate | audit-logged |
| `community.unhidePost` | STAFF:community.moderate | — |
| `community.createStory` | AUTH | approved-on-moderation media; 24h expiry |
| `community.listStoryFeed` | AUTH | unexpired, followed authors/clubs |
| `community.deleteStory` | SELF | author (or acting-club staff) |
| `community.requestMembership` | EXPLORER | open mode -> active immediately (BR-COM-6) |
| `community.listMembershipRequests` | STAFF:community.moderate | — |
| `community.approveMembershipRequest` | STAFF:community.moderate | pending only |
| `community.rejectMembershipRequest` | STAFF:community.moderate | pending only |
| `community.withdrawMembershipRequest` | SELF | pending only |
| `community.listMembers` | MEMBER or STAFF:community.moderate | — |
| `community.removeMember` | SELF or STAFF:community.moderate | self=left, staff=removed |

### Messaging

| operationId | Access | Ownership / rule |
|---|---|---|
| `messaging.openConversation` | AUTH | returns existing (BR-MSG-1); blocks enforced; asClubId requires STAFF:messaging |
| `messaging.listConversations` | AUTH | own; ?asClubId requires STAFF:messaging |
| `messaging.getUnreadCount` | AUTH | ?asClubId requires STAFF:messaging |
| `messaging.getConversation` | PARTICIPANT | participant user or staff of participant club |
| `messaging.listMessages` | PARTICIPANT | — |
| `messaging.sendMessage` | PARTICIPANT | clientMessageId idempotent; blocked -> 403 |
| `messaging.markConversationRead` | PARTICIPANT | monotonic (BR-MSG-5) |
| `messaging.muteConversation` | PARTICIPANT | — |
| `messaging.unmuteConversation` | PARTICIPANT | — |
| `messaging.broadcastToParticipants` | STAFF:messaging | optional sessionId (BR-MSG-6) |

### Notifications

| operationId | Access | Ownership / rule |
|---|---|---|
| `notifications.list` | AUTH | own; includes unreadCount in page meta |
| `notifications.markRead` | SELF | — |
| `notifications.markAllRead` | AUTH | — |
| `notifications.delete` | SELF | — |
| `notifications.registerPushDevice` | AUTH | upsert by Expo token; token rebinds to caller |
| `notifications.unregisterPushDevice` | SELF | — |

### Reviews

| operationId | Access | Ownership / rule |
|---|---|---|
| `reviews.create` | SELF | BR-REV-1 |
| `reviews.listMine` | EXPLORER | — |
| `reviews.listForClub` | PUBLIC | active reviews + rating summary |
| `reviews.upsertReply` | STAFF:community.moderate | review of own club |

### Media

| operationId | Access | Ownership / rule |
|---|---|---|
| `media.initiateUpload` | AUTH | purpose allowlist; club purposes need staff perm; Idempotency-Key |
| `media.completeUpload` | SELF | uploader only (BR-MED-2) |
| `media.get` | PUBLIC (optional auth; invalid credentials get 401) | approved+visible context: anyone; pending/rejected: owner; verification docs: club owner only (admins use admin.getVerificationRequest) |
| `media.delete` | SELF | owner; detaches references |
| `media.createAppeal` | SELF | rejected only; once (BR-MED-6) |

### Safety & Reports

| operationId | Access | Ownership / rule |
|---|---|---|
| `safety.createReport` | AUTH | target must exist and be visible |
| `safety.blockPerson` | AUTH | not self; removes follows (BR-SAF-1) |
| `safety.unblockPerson` | AUTH | — |
| `safety.listBlocks` | AUTH | — |
| `safety.listClubReports` | STAFF:community.moderate | reporter identity hidden (BR-SAF-4) |
| `safety.resolveClubReport` | STAFF:community.moderate | club-scoped reports; action hide\|dismiss |
| `safety.escalateReport` | STAFF:community.moderate | — |

### Clubs

| operationId | Access | Ownership / rule |
|---|---|---|
| `clubs.register` | CLUBACCT | caller becomes owner |
| `clubs.updateProfile` | STAFF:club.profile | media must be club-owned |
| `clubs.listMine` | CLUBACCT | clubs where caller is staff |
| `clubs.getDashboard` | STAFF:any | sections filtered by caller's permissions |
| `clubs.listLocations` | PUBLIC | non-archived |
| `clubs.createLocation` | STAFF:club.profile | — |
| `clubs.updateLocation` | STAFF:club.profile | location belongs to club |
| `clubs.archiveLocation` | STAFF:club.profile | archive; existing sessions keep reference |
| `clubs.getSettings` | STAFF:club.profile | — |
| `clubs.updateSettings` | STAFF:club.profile | — |
| `clubs.listManagers` | STAFF:any | — |
| `clubs.updateManagerPermissions` | OWNER | cannot target owner |
| `clubs.removeManager` | OWNER or SELF | owner removes; manager may leave |
| `clubs.inviteManager` | OWNER | email + permissions; 7-day expiry |
| `clubs.listManagerInvitations` | OWNER | — |
| `clubs.revokeManagerInvitation` | OWNER | — |
| `clubs.acceptManagerInvitation` | CLUBACCT | token in body; email must match (BR-CLB-3) |

### Verification

| operationId | Access | Ownership / rule |
|---|---|---|
| `verification.submit` | OWNER | documents = media(purpose=verification_document); one open request |
| `verification.getStatus` | OWNER | current + history; admin notes visible |
| `verification.respondToInfoRequest` | OWNER | needs_info only; adds documents/notes |

### Subscriptions

| operationId | Access | Ownership / rule |
|---|---|---|
| `subscriptions.get` | OWNER | — |
| `subscriptions.listAll` | ADMIN | filter by status |
| `subscriptions.setStatus` | ADMIN | until billing provider decided (Q-07); audit-logged |

### Campaigns

| operationId | Access | Ownership / rule |
|---|---|---|
| `campaigns.create` | STAFF:campaigns.manage | active subscription (BR-CMP-1) |
| `campaigns.listForClub` | STAFF:campaigns.manage | — |
| `campaigns.get` | STAFF:campaigns.manage | — |
| `campaigns.update` | STAFF:campaigns.manage | draft only |
| `campaigns.deleteDraft` | STAFF:campaigns.manage | draft only |
| `campaigns.send` | STAFF:campaigns.manage | now (202) or scheduledAt; Idempotency-Key |
| `campaigns.cancelScheduled` | STAFF:campaigns.manage | scheduled only |

### Analytics

| operationId | Access | Ownership / rule |
|---|---|---|
| `analytics.getClubOverview` | STAFF:analytics.view | active subscription; from/to |
| `analytics.getBookingStats` | STAFF:analytics.view | — |
| `analytics.getActivityStats` | STAFF:analytics.view | — |
| `analytics.getParticipantStats` | STAFF:analytics.view | aggregates only, no PII |
| `analytics.getFollowerStats` | STAFF:analytics.view | — |

### Exports

| operationId | Access | Ownership / rule |
|---|---|---|
| `exports.exportBookings` | STAFF:exports.download | CSV-injection safe; phone per BR-BKG-9 (needs `bookings.manage` too); audit-logged |
| `exports.exportParticipants` | STAFF:exports.download | approved only; phone per BR-BKG-9 (needs `bookings.manage` too); audit-logged |
| `exports.exportFollowers` | STAFF:exports.download | public profile fields only; the same people `social.listClubFollowers` shows the caller; audit-logged |

### Administration

| operationId | Access | Ownership / rule |
|---|---|---|
| `admin.getDashboard` | ADMIN | queues + headline counts |
| `admin.getPlatformStats` | ADMIN | from/to time series |
| `admin.listUsers` | ADMIN | — |
| `admin.getUser` | ADMIN | PII view audit-logged |
| `admin.suspendUser` | ADMIN | reason; not admins (BR-ADM-5) |
| `admin.restoreUser` | ADMIN | reason |
| `admin.listClubs` | ADMIN | — |
| `admin.getClub` | ADMIN | — |
| `admin.suspendClub` | ADMIN | reason (BR-CLB-9) |
| `admin.restoreClub` | ADMIN | reason |
| `admin.listActivities` | ADMIN | — |
| `admin.unpublishActivity` | ADMIN | sets unpublished_by_admin |
| `admin.listVerificationRequests` | ADMIN | — |
| `admin.getVerificationRequest` | ADMIN | signed doc URLs; view audit-logged (BR-ADM-4) |
| `admin.approveVerification` | ADMIN | — |
| `admin.rejectVerification` | ADMIN | reason |
| `admin.requestVerificationInfo` | ADMIN | note to club |
| `admin.listModerationCases` | ADMIN | ?status, ?kind=initial\|appeal |
| `admin.getModerationCase` | ADMIN | signed media URL |
| `admin.approveModerationCase` | ADMIN | — |
| `admin.rejectModerationCase` | ADMIN | reason |
| `admin.escalateModerationCase` | ADMIN | Q-15 |
| `admin.listReports` | ADMIN | — |
| `admin.getReport` | ADMIN | viewing a reported message is audit-logged; only that message is shown |
| `admin.dismissReport` | ADMIN | — |
| `admin.removeReportedContent` | ADMIN | content -> removed; optional suspend |
| `admin.listCampaigns` | ADMIN | — |
| `admin.listAuditLogs` | ADMIN | filters: actor, target, action, from/to |

### Health

| operationId | Access | Ownership / rule |
|---|---|---|
| `health.live` | PUBLIC | process only; version-neutral |
| `health.ready` | PUBLIC | 503 on dependency failure; no internal detail |
