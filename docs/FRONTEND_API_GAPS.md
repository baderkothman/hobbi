# Frontend API Gap Report

Status: **Reviewed 2026-12-24.** G-07 is approved as an additive API change (FD-13) and will be built before E06; G-01 and G-04 keep the interim UX. Every item was checked against `apps/api/openapi.json` (193 operations) and the docs it cites.

- No backend code has been changed, and none will be without your approval.
- Until a gap is resolved, the affected UI either uses the workaround listed below or is marked **blocked**. It never invents data or shows fake success.

**Severity:**

- **High:** a required workflow cannot be built correctly.
- **Medium:** it can be built, but the UX or cost is clearly worse.
- **Low:** polish.

## API contract gaps

### G-07: club pages don't return the explorer's membership state (High)

| | |
|---|---|
| **Affected screens** | E06 Club profile, P03 |
| **Evidence** | `discovery.getClub` returns `ClubView`, whose `viewer` field is only for staff. No operation lists the explorer's own memberships. `membershipMode` can be read only through the staff-only `clubs.getSettings`. Follow and mute state *can* be derived: `social.listFollowing?userId=<me>&type=club` returns followed clubs with `muted`. It is paginated, though, so checking one club means walking the list. |
| **Effect** | The page can't show "Member" or "Request pending", and can't decide between "Join" and "Request to join". After a reload, `community.withdrawMembershipRequest` (which needs `requestId`) can't be called. "Following" costs a paged scan. |
| **Expected capability** | An additive, optional `explorer` block on `ClubView` for signed-in explorers: `{ following, muted, membership: { id, status } \| null }`, plus a public `membershipMode`. A minimal alternative is `GET /v1/me/memberships`. |
| **Interim** | Follow and mute state come from the cached own-following list, fetched in full once per session and updated on follow or unfollow. "Join" shows the result as returned (`active` or `pending`). The withdraw action is offered only in the same session. Marked partial. |

### G-01: admins have no detail view for unpublished or draft activities (Medium)

| | |
|---|---|
| **Affected screens** | AD06 Activities |
| **Evidence** | `admin.listActivities` returns summaries. `discovery.getActivity` shows unpublished and draft activities only to the club's staff with `activities.manage`, and admins aren't mentioned. |
| **Effect** | An admin can't read the full description of an activity they unpublished, or of one that was reported, before deciding. |
| **Expected capability** | `admin.getActivity`, or admin access through `discovery.getActivity`, audit-logged. |
| **Interim** | AD06 shows the summary fields. When a report concerns the activity, it links to the report detail. |

### G-04: the club dashboard has no booking or session sections (Medium)

| | |
|---|---|
| **Affected screens** | C03 Dashboard |
| **Evidence** | `ClubDashboard` has `club`, `verificationStatus`, `subscription` and `counts{managers,pendingInvitations,locations}`. Its description says "Booking, activity and message sections join as those features land". Lists have no totals (API_STANDARDS §6). |
| **Effect** | The "N requests waiting" and "today's sessions" figures each need extra calls, and a count can only be shown as "20+". |
| **Expected capability** | Add `pendingBookings`, `sessionsToday`, `upcomingSessions` and `unreadConversations` to `ClubDashboard`. |
| **Interim** | The pending figure comes from `bookings.listForClub?status=pending&limit=20` plus `hasMore`. Totals come from `analytics.getClubOverview` and the unread count from `messaging.getUnreadCount?asClubId`. |

### G-03: server-generated text is in English only (Medium; depends on Q-06)

| | |
|---|---|
| **Affected screens** | E20 Notifications, push notifications, every category label, error details, emails |
| **Evidence** | `CategoryView.name` is English only (DECISIONS: 12 categories, English, Q-06). `NotificationView.title`/`body` are generated on the server. The problem `title`/`detail` is English. No operation reads `Accept-Language`. |
| **Effect** | An Arabic interface would show English category names, notifications and push text. |
| **Expected capability** | Either `Accept-Language` support, or structured notification `data` that carries the display parameters (activity title, club name, session time) so clients can render localized templates. Localized category names (`nameAr`, or a `names` map). Push text is localized on the server for each device's language, which needs G-06. |
| **Interim** | Clients translate categories by `slug`, notifications by `type` (falling back to the server text when a template needs a name that isn't in `data`), and errors by `code`. Push stays in English. |

### G-06: no server-side user preferences (Low/Medium)

| | |
|---|---|
| **Affected screens** | E24 Settings, E30 Push |
| **Evidence** | `UpdateMeRequest` has no language, appearance or notification-preference fields. No notification-preferences operation exists (mute exists only per conversation or per followed club). |
| **Effect** | Language and theme are stored per device. Push language can't follow the user. People can't choose which notification types they receive. |
| **Expected capability** | `locale` on the profile and the push device. Optionally, per-type notification preferences. |
| **Interim** | Preferences are stored on the device: a cookie on web, secure or async storage on native. No notification-preferences screen. |

### G-02: no list of the owner's own media (Low)

| | |
|---|---|
| **Affected screens** | E29 Media status |
| **Evidence** | `media.get` takes a single id. There is no `GET /me/media`. |
| **Effect** | Moderation states (pending, rejected, appealed) can be shown only where the media is embedded (avatar, post, logo, cover, story) or through `moderation.decided` notifications. There can't be a single "My uploads" screen. |
| **Interim** | The status is shown on each item. The notification deep-links to E29 with the media id. |

### G-10: explorers can't list session announcements (Low)

| | |
|---|---|
| **Affected screens** | E08 Booking detail |
| **Evidence** | `attendance.sendAnnouncement` exists, but no explorer-side read operation does. Announcements reach explorers only as `announcement` notifications. |
| **Interim** | E08 shows the announcement notifications whose `data` matches the session. |

### G-11: no per-club story list (Low)

| | |
|---|---|
| **Affected screens** | E06 Club profile, C15 |
| **Evidence** | `community.listStoryFeed` returns stories from accounts you follow, plus your own. No operation returns one club's stories. |
| **Interim** | The club profile shows no stories rail. C15 shows the club's own stories from the feed. |

## Platform and configuration gaps (frontend-owned, listed for visibility)

| ID | Gap | Affected | Proposal |
|---|---|---|---|
| G-09 | Password-reset and invitation links point to web routes (`PASSWORD_RESET_URL`, `CLUB_INVITATION_URL`). Native has no universal or app links. | A05, A07 on native | Phase 3: the web routes work on phones. Later, with your approval: associated domains (iOS) and verified app links (Android), served by `apps/web` on the production domain. That needs the production domain and an app identity (FD-08). |
| G-12 | Push delivery needs Q-11 credentials, `PUSH_TRANSPORT=expo` and a development build. Expo Go has no remote push in SDK 58. | E30 | Registration code is built and marked **blocked** until it is configured and tested on a device. |
| G-13 | Changing RTL at runtime on native needs `Updates.reloadAsync()`, which doesn't work in Expo Go. | Language switch (N) | Use a development build for RTL QA. Expo Go shows "restart the app to apply". |

## Design and asset gaps (need your approval; see FRONTEND_ARCHITECTURE §6)

| ID | Gap | Proposal |
|---|---|---|
| D-G1 | `tokens.json` has 8 category colours. The API seeds 12 slugs, and only some names match. | Map arts → `arts-crafts`, gaming → `games`, wellness → `fitness`, workshops → `learning`; music, social, sports and outdoors match. **Propose 4 new pairs** for `dance`, `food-drink`, `technology` and `volunteering`. |
| D-G2 | No dark palette, spacing scale, font weights, line heights, z-index, opacity or glass material tokens. | A proposed extension, previewed in the prototype. |
| D-G3 | No illustration or photography set. | Category covers are drawn procedurally from the logo's arch-and-dot geometry in category colours. No stock or third-party artwork. |
| D-G4 | UX law 7 mentions "the yellow Pro highlight … to promote Club Pro". That conflicts with the single-Pro-plan rule (no upsell). | Drop the rule. Yellow stays reserved for **Pending**. |
| D-G5 | UX law 4 lists a **Completed** booking state. The backend has `pending/approved/rejected/cancelled/expired` and records attendance separately. | The backend wins. "Attended" is shown from `attendance` together with the session `completed`. |
| D-G6 | `apps/mobile/app.json` is still the Expo template: name and slug `mobile`, scheme `mobile`, blue splash, template icons, no bundle identifiers. | Replace them with the Hobbi identity and icons from `design/brand`. The slug, scheme and bundle ids need your decision (FD-08). |
