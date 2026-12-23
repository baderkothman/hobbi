# Feature-to-Endpoint Matrix

Status: **Phase 1 draft, awaiting approval** (2026-12-23). This is the proposed REST inventory. It follows [API_STANDARDS.md](API_STANDARDS.md), and the access rule for every operation is in [RBAC_MATRIX.md](RBAC_MATRIX.md).

- Paths are shown in full. `/health/*` is version-neutral.
- An `operationId` is stable once it is published. Paths may still be adjusted for the `/v1/auth/*` routes once the F0 spike confirms how `@nestjs/authentication` exposes its routes (D-002). The operationIds will not change.
- The infrastructure routes `GET /docs` (Swagger UI) and `GET /docs/openapi.json` are not counted here.
- Background behaviours, such as offer expiry, reminders and pending-booking expiry, have no endpoints. [FEATURE_MATRIX.md](FEATURE_MATRIX.md) lists them as system (S) features.
- When this document disagrees with the generated `openapi.json`, `openapi.json` is authoritative. The Phase 2 drift check keeps them aligned.

Total: **193 operations** across **22 Swagger tags**. Each `operationId` and each method+path pair is unique; a generator script checks both.

| Tag | Operations |
|---|---|
| Authentication | 10 |
| Accounts | 5 |
| Discovery | 7 |
| Activities | 13 |
| Bookings | 9 |
| Waitlists | 7 |
| Attendance | 4 |
| Social | 12 |
| Community | 26 |
| Messaging | 10 |
| Notifications | 6 |
| Reviews | 4 |
| Media | 5 |
| Safety & Reports | 7 |
| Clubs | 17 |
| Verification | 3 |
| Subscriptions | 3 |
| Campaigns | 7 |
| Analytics | 5 |
| Exports | 3 |
| Administration | 28 |
| Health | 2 |

### Authentication

| Feature | Method | Path | operationId |
|---|---|---|---|
| Account registration | `POST` | `/v1/auth/register` | `auth.register` |
| Login | `POST` | `/v1/auth/login` | `auth.login` |
| Session management | `POST` | `/v1/auth/token/refresh` | `auth.refreshToken` |
| Logout | `POST` | `/v1/auth/logout` | `auth.logout` |
| Session management | `GET` | `/v1/auth/sessions` | `auth.listSessions` |
| Session revocation | `DELETE` | `/v1/auth/sessions/{sessionId}` | `auth.revokeSession` |
| Session revocation | `POST` | `/v1/auth/sessions/revoke-others` | `auth.revokeOtherSessions` |
| Password reset | `POST` | `/v1/auth/password/forgot` | `auth.requestPasswordReset` |
| Password reset | `POST` | `/v1/auth/password/reset` | `auth.resetPassword` |
| Password change | `POST` | `/v1/auth/password/change` | `auth.changePassword` |

### Accounts

| Feature | Method | Path | operationId |
|---|---|---|---|
| Profile management | `GET` | `/v1/me` | `accounts.getMe` |
| Profile management | `PATCH` | `/v1/me` | `accounts.updateMe` |
| Interests onboarding | `PUT` | `/v1/me/interests` | `accounts.replaceInterests` |
| Account deletion | `POST` | `/v1/me/deletion` | `accounts.requestDeletion` |
| Account deletion cancellation | `DELETE` | `/v1/me/deletion` | `accounts.cancelDeletion` |

### Discovery

| Feature | Method | Path | operationId |
|---|---|---|---|
| Browse categories | `GET` | `/v1/categories` | `discovery.listCategories` |
| Browse/search activities; location & advanced filters | `GET` | `/v1/activities` | `discovery.searchActivities` |
| Personalized recommendations | `GET` | `/v1/activities/recommended` | `discovery.listRecommendedActivities` |
| Retrieve public activity details | `GET` | `/v1/activities/{activityId}` | `discovery.getActivity` |
| Retrieve activity schedule | `GET` | `/v1/activities/{activityId}/sessions` | `discovery.listActivitySessions` |
| Discover clubs | `GET` | `/v1/clubs` | `discovery.searchClubs` |
| Retrieve public club details | `GET` | `/v1/clubs/{clubId}` | `discovery.getClub` |

### Activities

| Feature | Method | Path | operationId |
|---|---|---|---|
| Create draft activity | `POST` | `/v1/clubs/{clubId}/activities` | `activities.create` |
| Retrieve club activities (incl. drafts) | `GET` | `/v1/clubs/{clubId}/activities` | `activities.listForClub` |
| Update activity (location, pricing, capacity) | `PATCH` | `/v1/activities/{activityId}` | `activities.update` |
| Delete draft activity | `DELETE` | `/v1/activities/{activityId}` | `activities.deleteDraft` |
| Publish activity | `POST` | `/v1/activities/{activityId}/publish` | `activities.publish` |
| Unpublish activity | `POST` | `/v1/activities/{activityId}/unpublish` | `activities.unpublish` |
| Manage schedules | `POST` | `/v1/activities/{activityId}/sessions` | `activities.createSession` |
| Manage schedules / capacity | `PATCH` | `/v1/sessions/{sessionId}` | `activities.updateSession` |
| Manage schedules | `POST` | `/v1/sessions/{sessionId}/cancel` | `activities.cancelSession` |
| Create recurring series | `POST` | `/v1/activities/{activityId}/series` | `activities.createSeries` |
| Manage recurring series | `GET` | `/v1/activities/{activityId}/series` | `activities.listSeries` |
| Manage recurring series | `PATCH` | `/v1/series/{seriesId}` | `activities.updateSeries` |
| Manage recurring series | `POST` | `/v1/series/{seriesId}/end` | `activities.endSeries` |

### Bookings

| Feature | Method | Path | operationId |
|---|---|---|---|
| Submit booking request | `POST` | `/v1/sessions/{sessionId}/bookings` | `bookings.create` |
| Booking history | `GET` | `/v1/me/bookings` | `bookings.listMine` |
| Club booking queue | `GET` | `/v1/clubs/{clubId}/bookings` | `bookings.listForClub` |
| Booking details | `GET` | `/v1/bookings/{bookingId}` | `bookings.get` |
| Approve booking | `POST` | `/v1/bookings/{bookingId}/approve` | `bookings.approve` |
| Reject booking | `POST` | `/v1/bookings/{bookingId}/reject` | `bookings.reject` |
| Cancel booking | `POST` | `/v1/bookings/{bookingId}/cancel` | `bookings.cancel` |
| Digital booking ticket | `GET` | `/v1/bookings/{bookingId}/ticket` | `bookings.getTicket` |
| Export booking to calendar | `GET` | `/v1/bookings/{bookingId}/calendar.ics` | `bookings.exportCalendarEvent` |

### Waitlists

| Feature | Method | Path | operationId |
|---|---|---|---|
| Join waitlist | `POST` | `/v1/sessions/{sessionId}/waitlist-entries` | `waitlists.join` |
| Retrieve waitlist status | `GET` | `/v1/me/waitlist-entries` | `waitlists.listMine` |
| Manage waitlist entries | `GET` | `/v1/sessions/{sessionId}/waitlist-entries` | `waitlists.listForSession` |
| Leave waitlist / remove entry | `DELETE` | `/v1/waitlist-entries/{entryId}` | `waitlists.removeEntry` |
| Offer available spot | `POST` | `/v1/waitlist-entries/{entryId}/offer` | `waitlists.offerSpot` |
| Accept offer | `POST` | `/v1/waitlist-entries/{entryId}/accept` | `waitlists.acceptOffer` |
| Decline offer | `POST` | `/v1/waitlist-entries/{entryId}/decline` | `waitlists.declineOffer` |

### Attendance

| Feature | Method | Path | operationId |
|---|---|---|---|
| Retrieve participant lists | `GET` | `/v1/sessions/{sessionId}/participants` | `attendance.listParticipants` |
| Record attendance | `PUT` | `/v1/bookings/{bookingId}/attendance` | `attendance.recordAttendance` |
| Record attendance (ticket check-in) | `POST` | `/v1/sessions/{sessionId}/check-ins` | `attendance.checkInByTicket` |
| Send participant announcements | `POST` | `/v1/sessions/{sessionId}/announcements` | `attendance.sendAnnouncement` |

### Social

| Feature | Method | Path | operationId |
|---|---|---|---|
| Search people | `GET` | `/v1/users` | `social.searchPeople` |
| View person | `GET` | `/v1/users/{userId}` | `social.getPerson` |
| Follow person | `PUT` | `/v1/users/{userId}/follow` | `social.followPerson` |
| Unfollow person | `DELETE` | `/v1/users/{userId}/follow` | `social.unfollowPerson` |
| Follow club | `PUT` | `/v1/clubs/{clubId}/follow` | `social.followClub` |
| Mute followed club | `PATCH` | `/v1/clubs/{clubId}/follow` | `social.updateClubFollow` |
| Unfollow club | `DELETE` | `/v1/clubs/{clubId}/follow` | `social.unfollowClub` |
| Retrieve followers | `GET` | `/v1/users/{userId}/followers` | `social.listFollowers` |
| Retrieve following | `GET` | `/v1/users/{userId}/following` | `social.listFollowing` |
| Mutual connections | `GET` | `/v1/users/{userId}/mutual-connections` | `social.listMutualConnections` |
| Friends | `GET` | `/v1/me/friends` | `social.listFriends` |
| Retrieve club followers | `GET` | `/v1/clubs/{clubId}/followers` | `social.listClubFollowers` |

### Community

| Feature | Method | Path | operationId |
|---|---|---|---|
| Personalized community feed | `GET` | `/v1/feed` | `community.getFeed` |
| Create post (+ attach media) | `POST` | `/v1/posts` | `community.createPost` |
| Retrieve post | `GET` | `/v1/posts/{postId}` | `community.getPost` |
| Manage post | `PATCH` | `/v1/posts/{postId}` | `community.updatePost` |
| Manage post | `DELETE` | `/v1/posts/{postId}` | `community.deletePost` |
| Retrieve person's posts | `GET` | `/v1/users/{userId}/posts` | `community.listPersonPosts` |
| Retrieve club community posts | `GET` | `/v1/clubs/{clubId}/posts` | `community.listClubPosts` |
| Like post | `PUT` | `/v1/posts/{postId}/like` | `community.likePost` |
| Unlike post | `DELETE` | `/v1/posts/{postId}/like` | `community.unlikePost` |
| Retrieve comments | `GET` | `/v1/posts/{postId}/comments` | `community.listComments` |
| Comment on post | `POST` | `/v1/posts/{postId}/comments` | `community.createComment` |
| Delete comment | `DELETE` | `/v1/comments/{commentId}` | `community.deleteComment` |
| Pin post | `POST` | `/v1/posts/{postId}/pin` | `community.pinPost` |
| Unpin post | `POST` | `/v1/posts/{postId}/unpin` | `community.unpinPost` |
| Hide post | `POST` | `/v1/posts/{postId}/hide` | `community.hidePost` |
| Unhide post | `POST` | `/v1/posts/{postId}/unhide` | `community.unhidePost` |
| Publish story | `POST` | `/v1/stories` | `community.createStory` |
| Retrieve stories | `GET` | `/v1/stories` | `community.listStoryFeed` |
| Delete story | `DELETE` | `/v1/stories/{storyId}` | `community.deleteStory` |
| Request club membership | `POST` | `/v1/clubs/{clubId}/membership-requests` | `community.requestMembership` |
| Retrieve membership requests | `GET` | `/v1/clubs/{clubId}/membership-requests` | `community.listMembershipRequests` |
| Approve membership request | `POST` | `/v1/membership-requests/{requestId}/approve` | `community.approveMembershipRequest` |
| Reject membership request | `POST` | `/v1/membership-requests/{requestId}/reject` | `community.rejectMembershipRequest` |
| Withdraw membership request | `DELETE` | `/v1/membership-requests/{requestId}` | `community.withdrawMembershipRequest` |
| Retrieve club members | `GET` | `/v1/clubs/{clubId}/members` | `community.listMembers` |
| Manage club members (remove / leave) | `DELETE` | `/v1/clubs/{clubId}/members/{userId}` | `community.removeMember` |

### Messaging

| Feature | Method | Path | operationId |
|---|---|---|---|
| Create conversation (explorer-explorer / explorer-club) | `POST` | `/v1/conversations` | `messaging.openConversation` |
| Retrieve conversations (+ unread) | `GET` | `/v1/conversations` | `messaging.listConversations` |
| Unread counts | `GET` | `/v1/conversations/unread-count` | `messaging.getUnreadCount` |
| Retrieve conversation | `GET` | `/v1/conversations/{conversationId}` | `messaging.getConversation` |
| Retrieve messages | `GET` | `/v1/conversations/{conversationId}/messages` | `messaging.listMessages` |
| Send message (real-time delivery) | `POST` | `/v1/conversations/{conversationId}/messages` | `messaging.sendMessage` |
| Read indicators | `POST` | `/v1/conversations/{conversationId}/read` | `messaging.markConversationRead` |
| Mute conversation | `PUT` | `/v1/conversations/{conversationId}/mute` | `messaging.muteConversation` |
| Unmute conversation | `DELETE` | `/v1/conversations/{conversationId}/mute` | `messaging.unmuteConversation` |
| Broadcast to activity participants | `POST` | `/v1/activities/{activityId}/broadcasts` | `messaging.broadcastToParticipants` |

### Notifications

| Feature | Method | Path | operationId |
|---|---|---|---|
| Retrieve notifications | `GET` | `/v1/notifications` | `notifications.list` |
| Mark notification read | `POST` | `/v1/notifications/{notificationId}/read` | `notifications.markRead` |
| Mark all read | `POST` | `/v1/notifications/read-all` | `notifications.markAllRead` |
| Manage notifications (dismiss) | `DELETE` | `/v1/notifications/{notificationId}` | `notifications.delete` |
| Register push device | `POST` | `/v1/push-devices` | `notifications.registerPushDevice` |
| Unregister push device | `DELETE` | `/v1/push-devices/{deviceId}` | `notifications.unregisterPushDevice` |

### Reviews

| Feature | Method | Path | operationId |
|---|---|---|---|
| Create booking-linked review | `POST` | `/v1/bookings/{bookingId}/review` | `reviews.create` |
| Personal review history | `GET` | `/v1/me/reviews` | `reviews.listMine` |
| Retrieve club reviews | `GET` | `/v1/clubs/{clubId}/reviews` | `reviews.listForClub` |
| Club reply to review | `PUT` | `/v1/reviews/{reviewId}/reply` | `reviews.upsertReply` |

### Media

| Feature | Method | Path | operationId |
|---|---|---|---|
| Initiate upload | `POST` | `/v1/media/uploads` | `media.initiateUpload` |
| Complete upload (validate/process) | `POST` | `/v1/media/{mediaId}/complete` | `media.completeUpload` |
| Retrieve authorized media | `GET` | `/v1/media/{mediaId}` | `media.get` |
| Delete media | `DELETE` | `/v1/media/{mediaId}` | `media.delete` |
| Moderation appeal | `POST` | `/v1/media/{mediaId}/appeals` | `media.createAppeal` |

### Safety & Reports

| Feature | Method | Path | operationId |
|---|---|---|---|
| Report users / content | `POST` | `/v1/reports` | `safety.createReport` |
| Block user | `PUT` | `/v1/users/{userId}/block` | `safety.blockPerson` |
| Unblock user | `DELETE` | `/v1/users/{userId}/block` | `safety.unblockPerson` |
| Retrieve blocked users | `GET` | `/v1/me/blocks` | `safety.listBlocks` |
| Retrieve club community reports | `GET` | `/v1/clubs/{clubId}/reports` | `safety.listClubReports` |
| Manage club community reports | `POST` | `/v1/reports/{reportId}/resolve` | `safety.resolveClubReport` |
| Escalate report to admins | `POST` | `/v1/reports/{reportId}/escalate` | `safety.escalateReport` |

### Clubs

| Feature | Method | Path | operationId |
|---|---|---|---|
| Register club | `POST` | `/v1/clubs` | `clubs.register` |
| Manage club profile, logo, cover, contact info | `PATCH` | `/v1/clubs/{clubId}` | `clubs.updateProfile` |
| Retrieve my clubs | `GET` | `/v1/me/clubs` | `clubs.listMine` |
| Club dashboard | `GET` | `/v1/clubs/{clubId}/dashboard` | `clubs.getDashboard` |
| Manage locations | `GET` | `/v1/clubs/{clubId}/locations` | `clubs.listLocations` |
| Manage locations | `POST` | `/v1/clubs/{clubId}/locations` | `clubs.createLocation` |
| Manage locations | `PATCH` | `/v1/clubs/{clubId}/locations/{locationId}` | `clubs.updateLocation` |
| Manage locations | `DELETE` | `/v1/clubs/{clubId}/locations/{locationId}` | `clubs.archiveLocation` |
| Manage club settings | `GET` | `/v1/clubs/{clubId}/settings` | `clubs.getSettings` |
| Manage club settings | `PATCH` | `/v1/clubs/{clubId}/settings` | `clubs.updateSettings` |
| Retrieve club managers | `GET` | `/v1/clubs/{clubId}/managers` | `clubs.listManagers` |
| Manage manager permissions | `PATCH` | `/v1/clubs/{clubId}/managers/{userId}` | `clubs.updateManagerPermissions` |
| Remove club manager | `DELETE` | `/v1/clubs/{clubId}/managers/{userId}` | `clubs.removeManager` |
| Invite club manager | `POST` | `/v1/clubs/{clubId}/manager-invitations` | `clubs.inviteManager` |
| Invite club manager | `GET` | `/v1/clubs/{clubId}/manager-invitations` | `clubs.listManagerInvitations` |
| Invite club manager | `DELETE` | `/v1/clubs/{clubId}/manager-invitations/{invitationId}` | `clubs.revokeManagerInvitation` |
| Invite club manager (accept) | `POST` | `/v1/manager-invitations/accept` | `clubs.acceptManagerInvitation` |

### Verification

| Feature | Method | Path | operationId |
|---|---|---|---|
| Upload documents + submit verification request | `POST` | `/v1/clubs/{clubId}/verification-requests` | `verification.submit` |
| Retrieve verification status | `GET` | `/v1/clubs/{clubId}/verification` | `verification.getStatus` |
| Respond to info request | `POST` | `/v1/verification-requests/{requestId}/responses` | `verification.respondToInfoRequest` |

### Subscriptions

| Feature | Method | Path | operationId |
|---|---|---|---|
| Retrieve subscription status | `GET` | `/v1/clubs/{clubId}/subscription` | `subscriptions.get` |
| Monitor club subscription statuses | `GET` | `/v1/admin/subscriptions` | `subscriptions.listAll` |
| Manage subscription status | `PUT` | `/v1/admin/clubs/{clubId}/subscription` | `subscriptions.setStatus` |

### Campaigns

| Feature | Method | Path | operationId |
|---|---|---|---|
| Create campaign | `POST` | `/v1/clubs/{clubId}/campaigns` | `campaigns.create` |
| Retrieve campaign history | `GET` | `/v1/clubs/{clubId}/campaigns` | `campaigns.listForClub` |
| Retrieve campaign | `GET` | `/v1/campaigns/{campaignId}` | `campaigns.get` |
| Edit draft campaign | `PATCH` | `/v1/campaigns/{campaignId}` | `campaigns.update` |
| Delete draft campaign | `DELETE` | `/v1/campaigns/{campaignId}` | `campaigns.deleteDraft` |
| Send audience campaign / promotion / additional reminder | `POST` | `/v1/campaigns/{campaignId}/send` | `campaigns.send` |
| Cancel scheduled campaign | `POST` | `/v1/campaigns/{campaignId}/cancel` | `campaigns.cancelScheduled` |

### Analytics

| Feature | Method | Path | operationId |
|---|---|---|---|
| Club performance analytics | `GET` | `/v1/clubs/{clubId}/analytics/overview` | `analytics.getClubOverview` |
| Booking statistics | `GET` | `/v1/clubs/{clubId}/analytics/bookings` | `analytics.getBookingStats` |
| Activity statistics | `GET` | `/v1/clubs/{clubId}/analytics/activities` | `analytics.getActivityStats` |
| Participant analytics | `GET` | `/v1/clubs/{clubId}/analytics/participants` | `analytics.getParticipantStats` |
| Followers analytics | `GET` | `/v1/clubs/{clubId}/analytics/followers` | `analytics.getFollowerStats` |

### Exports

| Feature | Method | Path | operationId |
|---|---|---|---|
| Export bookings to CSV | `GET` | `/v1/clubs/{clubId}/exports/bookings.csv` | `exports.exportBookings` |
| Export participants to CSV | `GET` | `/v1/clubs/{clubId}/exports/participants.csv` | `exports.exportParticipants` |
| Export followers to CSV | `GET` | `/v1/clubs/{clubId}/exports/followers.csv` | `exports.exportFollowers` |

### Administration

| Feature | Method | Path | operationId |
|---|---|---|---|
| Global platform dashboard | `GET` | `/v1/admin/dashboard` | `admin.getDashboard` |
| Platform statistics | `GET` | `/v1/admin/stats` | `admin.getPlatformStats` |
| User management | `GET` | `/v1/admin/users` | `admin.listUsers` |
| User management | `GET` | `/v1/admin/users/{userId}` | `admin.getUser` |
| Suspend user | `POST` | `/v1/admin/users/{userId}/suspend` | `admin.suspendUser` |
| Restore user | `POST` | `/v1/admin/users/{userId}/restore` | `admin.restoreUser` |
| Club management | `GET` | `/v1/admin/clubs` | `admin.listClubs` |
| Club management | `GET` | `/v1/admin/clubs/{clubId}` | `admin.getClub` |
| Suspend club | `POST` | `/v1/admin/clubs/{clubId}/suspend` | `admin.suspendClub` |
| Restore club | `POST` | `/v1/admin/clubs/{clubId}/restore` | `admin.restoreClub` |
| Activity management | `GET` | `/v1/admin/activities` | `admin.listActivities` |
| Unpublish inappropriate activity | `POST` | `/v1/admin/activities/{activityId}/unpublish` | `admin.unpublishActivity` |
| Review verification documents | `GET` | `/v1/admin/verification-requests` | `admin.listVerificationRequests` |
| Review verification documents | `GET` | `/v1/admin/verification-requests/{requestId}` | `admin.getVerificationRequest` |
| Approve club verification | `POST` | `/v1/admin/verification-requests/{requestId}/approve` | `admin.approveVerification` |
| Reject club verification | `POST` | `/v1/admin/verification-requests/{requestId}/reject` | `admin.rejectVerification` |
| Request additional verification info | `POST` | `/v1/admin/verification-requests/{requestId}/request-info` | `admin.requestVerificationInfo` |
| Media moderation queue | `GET` | `/v1/admin/moderation-cases` | `admin.listModerationCases` |
| Media moderation queue | `GET` | `/v1/admin/moderation-cases/{caseId}` | `admin.getModerationCase` |
| Approve moderation case | `POST` | `/v1/admin/moderation-cases/{caseId}/approve` | `admin.approveModerationCase` |
| Reject moderation case | `POST` | `/v1/admin/moderation-cases/{caseId}/reject` | `admin.rejectModerationCase` |
| Escalate moderation case | `POST` | `/v1/admin/moderation-cases/{caseId}/escalate` | `admin.escalateModerationCase` |
| Manage user and content reports | `GET` | `/v1/admin/reports` | `admin.listReports` |
| Manage user and content reports | `GET` | `/v1/admin/reports/{reportId}` | `admin.getReport` |
| Dismiss report | `POST` | `/v1/admin/reports/{reportId}/dismiss` | `admin.dismissReport` |
| Remove inappropriate content | `POST` | `/v1/admin/reports/{reportId}/remove-content` | `admin.removeReportedContent` |
| Monitor campaigns | `GET` | `/v1/admin/campaigns` | `admin.listCampaigns` |
| Retrieve audit logs | `GET` | `/v1/admin/audit-logs` | `admin.listAuditLogs` |

### Health

| Feature | Method | Path | operationId |
|---|---|---|---|
| Liveness check | `GET` | `/health/live` | `health.live` |
| Readiness: database + storage connectivity | `GET` | `/health/ready` | `health.ready` |
