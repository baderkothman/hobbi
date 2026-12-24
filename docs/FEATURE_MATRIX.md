# Feature Matrix

Status: **Phase 1 draft, awaiting approval** (2026-12-23). Every feature bullet in the brief is listed here, with:

- the actors who use it (E = Explorer, C = Club staff, A = Admin, S = system or background job)
- the operations that deliver it (see [FEATURE_ENDPOINT_MATRIX.md](FEATURE_ENDPOINT_MATRIX.md))
- the roadmap milestone ([IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md))

Every feature is **Planned** unless marked ✅. A ✅ is added when the feature passes the definition of done, and its tests are listed in [TEST_RESULTS.md](TEST_RESULTS.md).

| Module | Feature (brief) | Actors | Delivered by | Milestone |
|---|---|---|---|---|
| Auth & Accounts | Account registration | E C | `auth.register` | F4 ✅ |
| | Login and logout | E C A | `auth.login`, `auth.logout`, `auth.refreshToken` | F4 ✅ |
| | Session management and revocation | E C A | `auth.listSessions`, `auth.revokeSession`, `auth.revokeOtherSessions` | F4 ✅ |
| | Password reset and change | E C A | `auth.requestPasswordReset`, `auth.resetPassword`, `auth.changePassword` | F4 ✅ |
| | Profile management | E C | `accounts.getMe`, `accounts.updateMe` | M1 ✅, avatar M2 ✅ |
| | Interests onboarding | E | `discovery.listCategories`, `accounts.replaceInterests` | M1 ✅ |
| | Account deletion and cancellation | E C | `accounts.requestDeletion`, `accounts.cancelDeletion`, plus the S anonymization job | M1 ✅ (BR-ACC-9 covered by Q-24: owners cannot delete) |
| | Role-based authorization | all | Global deny-by-default guard and policies (D-003) | F4 (framework ✅); club staff access M3 ✅ (`ClubAccess`) |
| Discovery | Browse and search activities | E (and anonymous visitors) | `discovery.searchActivities` | M4 ✅ |
| | Browse categories | E | `discovery.listCategories` | M1 ✅ |
| | Location and advanced filters | E | `discovery.searchActivities` (geo, date, price, availability) | M4 ✅ |
| | Personalized recommendations | E | `discovery.listRecommendedActivities` | M4 ✅ (interests and location; booking history M5, follows M7) |
| | Discover clubs | E | `discovery.searchClubs` | M4 ✅ |
| | Public club and activity details | E | `discovery.getClub`, `discovery.getActivity`, `discovery.listActivitySessions`, `activities.listForClub`, `clubs.listLocations` | M3 ✅ / M4 ✅ |
| Activities | Create, retrieve, update and delete draft activities | C | `activities.create`, `activities.listForClub`, `discovery.getActivity`, `activities.update`, `activities.deleteDraft` | M4 ✅ (archive pending Q-25) |
| | Publish and unpublish | C | `activities.publish`, `activities.unpublish` | M4 ✅ |
| | Schedules, locations, pricing and capacity | C | `activities.createSession`, `activities.updateSession`, `activities.cancelSession`, `activities.update`, `clubs.createLocation` | M4 ✅ |
| | Recurring series | C S | `activities.createSeries`, `activities.listSeries`, `activities.updateSeries`, `activities.endSeries`, plus the S horizon job | M4 ✅ |
| Bookings | Submit booking requests | E | `bookings.create` | M5 ✅ |
| | Booking history and details | E C | `bookings.listMine`, `bookings.get`, `bookings.listForClub` | M5 ✅ |
| | Approve, reject and cancel | C E | `bookings.approve`, `bookings.reject`, `bookings.cancel` | M5 ✅ |
| | Digital tickets | E | `bookings.getTicket` | M5 ✅ |
| | Export to personal calendars | E | `bookings.exportCalendarEvent` | M5 ✅ |
| | Enforce capacity limits | S | Atomic seat claim plus CHECK constraint (DATABASE_DESIGN §8) | M5 ✅ |
| | Status transitions | S | Guarded transitions, `booking_events`, and the S pending-expiry sweep | M5 ✅ |
| Waitlists | Join and leave | E | `waitlists.join`, `waitlists.removeEntry` | M5 ✅ |
| | Waitlist status | E | `waitlists.listMine` | M5 ✅ |
| | Manage entries | C | `waitlists.listForSession`, `waitlists.removeEntry` | M5 ✅ |
| | Offer available spots | C S | `waitlists.offerSpot`, plus automatic offers when a seat is released | M5 ✅ |
| | Accept or decline offers | E | `waitlists.acceptOffer`, `waitlists.declineOffer` | M5 ✅ |
| | Offer expiration | S | Offer-expiry sweep (D-009) | M5 ✅ |
| Attendance | Participant lists | C | `attendance.listParticipants` | M5 ✅ |
| | Record attendance | C | `attendance.recordAttendance`, `attendance.checkInByTicket` | M5 ✅ |
| | Participant announcements | C | `attendance.sendAnnouncement` | M6 ✅ |
| Social | Search and view people | E | `social.searchPeople`, `social.getPerson` | M7 ✅ |
| | Follow and unfollow people | E | `social.followPerson`, `social.unfollowPerson` | M7 ✅ |
| | Follow and unfollow clubs | E | `social.followClub`, `social.unfollowClub` | M7 ✅ |
| | Followers and following | E C | `social.listFollowers`, `social.listFollowing`, `social.listClubFollowers` | M7 ✅ |
| | Mutual connections and friends | E | `social.listMutualConnections`, `social.listFriends` | M7 ✅ |
| | Mute followed clubs | E | `social.updateClubFollow` | M7 ✅ |
| | Clubs cannot follow | S | Policy: only explorers may follow (BR-CLB-8) | M7 |
| Community | Personalized feeds | E C | `community.getFeed` | M9 ✅ |
| | Create and manage posts | E C | `community.createPost`, `community.getPost`, `community.updatePost`, `community.deletePost`, `community.listPersonPosts`, `community.listClubPosts` | M9 ✅ |
| | Publish and retrieve stories | E C | `community.createStory`, `community.listStoryFeed`, `community.deleteStory`, plus the S expiry job | M9 ✅ |
| | Associate media with posts | E C | `community.createPost` (`mediaIds`); media is fixed once posted, `community.updatePost` edits text and visibility | M9 ✅ |
| | Like, unlike and comment | E C | `community.likePost`, `community.unlikePost`, `community.listComments`, `community.createComment`, `community.deleteComment` | M9 ✅ |
| | Request club membership | E | `community.requestMembership`, `community.withdrawMembershipRequest` | M9 ✅ |
| | Approve and reject membership | C | `community.listMembershipRequests`, `community.approveMembershipRequest`, `community.rejectMembershipRequest` | M9 ✅ |
| | Retrieve and manage members | C E | `community.listMembers`, `community.removeMember` | M9 ✅ |
| | Pin, unpin and hide posts | C | `community.pinPost`, `community.unpinPost`, `community.hidePost`, `community.unhidePost` | M9 ✅ |
| Messaging | Create and retrieve conversations | E C | `messaging.openConversation`, `messaging.listConversations`, `messaging.getConversation` | M8 ✅ |
| | Explorer-to-explorer and explorer-to-club | E C | `messaging.openConversation` (target is a user or a club) | M8 ✅ |
| | Send and retrieve messages | E C | `messaging.sendMessage`, `messaging.listMessages` | M8 ✅ |
| | Real-time delivery | S | Socket.IO `message.created` ([WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md)) | M8 ✅ |
| | Read indicators and unread counts | E C | `messaging.markConversationRead`, `messaging.getUnreadCount`, `conversation.read` event | M8 ✅ |
| | Mute conversations | E C | `messaging.muteConversation`, `messaging.unmuteConversation` | M8 ✅ |
| | Broadcast to participants | C | `messaging.broadcastToParticipants` | M8 ✅ |
| Notifications | Retrieve and manage | E C A | `notifications.list`, `notifications.delete` | M6 ✅ |
| | Mark one or all read | E C A | `notifications.markRead`, `notifications.markAllRead` | M6 ✅ |
| | Push device registration | E C | `notifications.registerPushDevice`, `notifications.unregisterPushDevice` | M6 ✅ |
| | Booking, membership, messaging and waitlist notifications | S | Outbox producers in each module (BR-NTF-2) | M6 onward (bookings, waitlists, sessions, decisions ✅) |
| | Activity reminders | S | Reminder sweep at T-24 h and T-2 h (BR-NTF-3) | M6 ✅ |
| Reviews | Booking-linked reviews | E | `reviews.create` | M10 ✅ |
| | Personal review history | E | `reviews.listMine` | M10 ✅ |
| | Club reviews | anyone | `reviews.listForClub` | M10 ✅ |
| | Club replies | C | `reviews.upsertReply` | M10 ✅ |
| Media | Initiate and complete uploads | E C | `media.initiateUpload`, `media.completeUpload` | M2 ✅ (avatar purpose; others in M3/M9) |
| | Images and videos | S | Purpose and type allowlist (BR-MED-1) | M2 ✅ images; video inspection built, opens in M9 |
| | Process and validate | S | Validation on complete (BR-MED-2, Q-12), lossless metadata stripping (Q-23) | M2 ✅ (video metadata in M9) |
| | Retrieve authorized media | E C A | `media.get` | M2 ✅ |
| | Private storage pending moderation | S | Private bucket and policy-gated signed URLs (D-007) | M2 ✅ |
| | Moderation appeals | E A | `media.createAppeal`, `admin.listModerationCases` | M2 ✅ |
| | (Delete own media) | E C | `media.delete` | M2 ✅ |
| Safety & Reports | Report users and content | E C | `safety.createReport` | M7 ✅ (messages M8 ✅) |
| | Block and unblock | E | `safety.blockPerson`, `safety.unblockPerson`, `safety.listBlocks` | M7 ✅ |
| | Enforce block restrictions | S | Shared `BlockService` used by social, messaging, community and discovery of people (BR-SAF-1) | M7 onward |
| | Club community reports | C | `safety.listClubReports`, `safety.resolveClubReport` | M9 ✅ |
| | Escalate to admins | C | `safety.escalateReport` | M9 ✅ |
| Club Management | Register clubs | C | `clubs.register` | M3 ✅ |
| | Profiles, logos and cover media | C | `clubs.updateProfile` | M3 ✅ |
| | Contact information and locations | C | `clubs.updateProfile`, `clubs.listLocations`, `clubs.createLocation`, `clubs.updateLocation`, `clubs.archiveLocation` | M3 ✅ |
| | Dashboards | C | `clubs.getDashboard`, `clubs.listMine` | M3 ✅ (extended as features land, M12) |
| | Invite and remove managers | C | `clubs.inviteManager`, `clubs.listManagerInvitations`, `clubs.revokeManagerInvitation`, `clubs.acceptManagerInvitation`, `clubs.listManagers`, `clubs.removeManager` | M3 ✅ |
| | Manager permissions | C | `clubs.updateManagerPermissions` | M3 ✅ |
| | Club settings | C | `clubs.getSettings`, `clubs.updateSettings` | M3 ✅ |
| | Subscription status | C A | `subscriptions.get`, `subscriptions.setStatus`, `subscriptions.listAll` | M3 ✅ |
| | Upload verification documents | C | `media.initiateUpload` (`purpose=verification_document`), `verification.submit` | M3 ✅ |
| | Submit verification requests | C | `verification.submit`, `verification.respondToInfoRequest` | M3 ✅ |
| | Verification status | C | `verification.getStatus` | M3 ✅ |
| Campaigns | Create and send audience campaigns | C | `campaigns.create`, `campaigns.update`, `campaigns.deleteDraft`, `campaigns.send`, `campaigns.cancelScheduled` | M11 |
| | Campaign history | C | `campaigns.listForClub`, `campaigns.get` | M11 |
| | Promotional announcements | C | `campaigns.send` (`type=promotion`) | M11 |
| | Additional activity reminders | C S | `campaigns.send` (`type=activity_reminder`) | M11 |
| Analytics & Exports | Club performance | C | `analytics.getClubOverview` | M12 |
| | Booking, activity, participant and follower statistics | C | `analytics.getBookingStats`, `analytics.getActivityStats`, `analytics.getParticipantStats`, `analytics.getFollowerStats` | M12 |
| | Exports of bookings, participants and followers to CSV | C | `exports.exportBookings`, `exports.exportParticipants`, `exports.exportFollowers` | M12 |
| Administration | Global dashboard and platform statistics | A | `admin.getDashboard`, `admin.getPlatformStats` | M13 ✅ |
| | User, club and activity management | A | `admin.listUsers`, `admin.getUser`, `admin.listClubs`, `admin.getClub`, `admin.listActivities` | M13 ✅ |
| | Suspend and restore users and clubs | A | `admin.suspendUser`, `admin.restoreUser`, `admin.suspendClub`, `admin.restoreClub` | M13 ✅ |
| | Unpublish inappropriate activities | A | `admin.unpublishActivity` | M13 ✅ |
| | Verification review (approve, reject, request info) | A | `admin.listVerificationRequests`, `admin.getVerificationRequest`, `admin.approveVerification`, `admin.rejectVerification`, `admin.requestVerificationInfo` | M3 ✅ |
| | Media moderation queues (approve, reject, escalate) | A | `admin.listModerationCases`, `admin.getModerationCase`, `admin.approveModerationCase`, `admin.rejectModerationCase`, `admin.escalateModerationCase` | M2 ✅ |
| | Reports (dismiss, remove content) | A | `admin.listReports`, `admin.getReport`, `admin.dismissReport`, `admin.removeReportedContent` | M13 ✅ |
| | Monitor subscriptions and campaigns | A | `subscriptions.listAll`, `admin.listCampaigns` | `subscriptions.listAll` M3 ✅; `admin.listCampaigns` with campaigns (M11) |
| | Audit logs | A | `admin.listAuditLogs`, with `AuditLogService` from F4 | M13 ✅ |
| System & Health | Health, database, storage, readiness and liveness | S | `health.live`, `health.ready` | F1 ✅ |
| | Structured errors and logging | S | Problem+json filter, JSON logger and redaction | F1 ✅ |
