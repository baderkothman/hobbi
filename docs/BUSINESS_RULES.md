# Business Rules

Status: **Phase 1 draft, awaiting approval** (2026-12-23). `[Q-xx]` marks a rule that depends on an open question in [DECISIONS.md](DECISIONS.md). Until that question is answered, the proposed default applies.

The service layer enforces every rule here, and tests cover it. Rules that protect data integrity are **also** enforced by database constraints (see [DATABASE_DESIGN.md](DATABASE_DESIGN.md)).

## 1. Accounts and identity

| ID | Rule |
|---|---|
| BR-ACC-1 | Registration picks `account_type` as `explorer` or `club`. `admin` cannot be chosen through the API [Q-15]. |
| BR-ACC-2 | Explorers must be **18 or older**, judged from the declared date of birth in UTC. Club accounts follow the same rule [Q-01c, Q-05]. Under-age sign-ups are rejected with 422 `AGE_REQUIREMENT_NOT_MET`, and the date of birth is not stored. |
| BR-ACC-3 | An email belongs to at most one account. Matching is case-insensitive. |
| BR-ACC-4 | A password must be 10 to 128 characters long. It is hashed with scrypt (D-002) and never logged or returned. |
| BR-ACC-5 | Changing or resetting a password revokes every other session and refresh token. |
| BR-ACC-6 | Password reset responses are identical whether or not the email exists, so accounts cannot be enumerated. Reset tokens are single-use, stored as hashes, and expire after 30 minutes. |
| BR-ACC-7 | A suspended user cannot sign in, and existing sessions are revoked at suspension. Their public content is hidden while they are suspended. *As built in M13:* sessions, tokens and live connections end at once; profile, avatar and media are hidden; conversations become read-only; bookings are kept [Q-39]. |
| BR-ACC-8 | Requesting deletion needs the current password. The account goes to `pending_deletion` and all its sessions are revoked except the current one. Deletion can be cancelled during the grace period [Q-08]. During that period the user can still sign in, but only to a restricted session: profile, cancel deletion, logout, sessions, and (since M6) unregistering push devices. Afterwards a job anonymizes the account (DATABASE_DESIGN §7). |
| BR-ACC-9 | A club owner cannot delete their account while they still own a club with future approved bookings. They must cancel those bookings or transfer ownership through support first [Q-19]. |
| BR-ACC-10 | Interests are a set of active category IDs. Replacing them is idempotent and capped at 20. |

## 2. Clubs, staff, verification and subscription

| ID | Rule |
|---|---|
| BR-CLB-1 | Only `club` accounts can register clubs. The registering account becomes the **owner**, and a club has exactly one owner. |
| BR-CLB-2 | A manager acts only within the permissions granted to them. The owner holds every permission. Managing staff, verification and viewing the subscription are owner-only [Q-18]. |
| BR-CLB-3 | Manager invitations go to an email address, expire after 7 days, and are single-use. Only a `club` account whose email matches can accept one [Q-01b]. |
| BR-CLB-4 | Removing a manager takes effect immediately. Their realtime room membership is revoked as well. *As built in M8:* also when a manager loses `messaging`. |
| BR-CLB-5 | Verification status and subscription status are **independent**. Neither one changes the other. |
| BR-CLB-6 | Only one verification request can be open (`submitted` or `needs_info`) at a time. Documents must be media with the purpose `verification_document`. They are never public; only the owner and admins can access them. |
| BR-CLB-7 | Only an admin approves or rejects verification, and every decision is audit-logged. A rejected club may submit a new request. |
| BR-CLB-8 | Clubs cannot follow people or clubs. Club accounts cannot use the follow endpoints. |
| BR-CLB-9 | A suspended club is hidden from discovery. Its activities cannot be booked, and its staff cannot publish or send campaigns. Existing bookings remain, and the club's staff are notified. |
| BR-SUB-1 | Until a billing provider is chosen, only an admin can change subscription status [Q-07]. |
| BR-SUB-2 | An `active` subscription is required to **publish** activities, send campaigns, and view analytics or exports [Q-07]. |

## 3. Activities, sessions and series

| ID | Rule |
|---|---|
| BR-ACT-1 | New activities start as `draft`. Drafts are visible only to staff with `activities.manage`. |
| BR-ACT-2 | Publishing requires that the club is `active` and `verified`, the subscription is `active` [Q-07], and there is at least one future `scheduled` session. All required fields must be present: title, category, location, price and capacity. |
| BR-ACT-3 | Unpublishing removes the activity from discovery and from new bookings. Existing bookings are **kept**; cancelling them is a separate action on each session. An activity unpublished by an admin (`unpublished_by_admin`) cannot be republished by the club. |
| BR-ACT-4 | Only a draft with no bookings can be deleted (409 `ACTIVITY_NOT_DRAFT` otherwise). Published or unpublished activities are archived instead. *As built in M4: the endpoint inventory has no archive operation, so they can only be unpublished (Q-25, decided).* |
| BR-ACT-5 | Session times are stored in UTC together with the venue's IANA time zone, and `ends_at` must be after `starts_at`. Sessions in the past cannot be created or moved, and only future `scheduled` sessions can be changed or cancelled. A session's own location overrides the activity's. Series keep a fixed **local** start time across daylight-saving changes: a local time that does not exist (clocks spring forward) moves forward by the gap; a local time that occurs twice (clocks fall back) takes its first occurrence. |
| BR-ACT-6 | Capacity can never be set below the number of seats already reserved (409 `CAPACITY_BELOW_RESERVED`). |
| BR-ACT-7 | When a session that has bookings changes its start time or location, every booked participant gets a notification. |
| BR-ACT-8 | Cancelling a session cancels all its pending and approved bookings (`cancelled_by = club`), expires its waitlist, and notifies participants. |
| BR-ACT-9 | A series generates sessions on a rolling horizon of 90 days (a daily job extends it). It yields **at most one session per local date**, so a session that was moved or cancelled is never generated again. Editing a series changes only **future sessions with no bookings that were not edited by hand**: they are replaced by sessions following the new rule. Hand-edited and booked sessions keep their time and settings. Ending a series stops generation and cancels future sessions that have no bookings (hand-edited ones included); sessions that do have bookings are kept. Without a capacity (none on the series and no activity default), nothing is generated until one is set. |
| BR-ACT-10 | Price is shown for information only. **No payment is taken in the app**; activity payments happen directly with the club. |

### Discovery

| ID | Rule |
|---|---|
| BR-DSC-1 | Discovery lists only published activities of clubs that are `active` and `verified` and that have at least one upcoming `scheduled` session, each shown with its next matching session. Drafts, unpublished activities and activities of suspended clubs answer 404 to everyone except the club's staff with `activities.manage`. An activity whose club loses verification leaves search and recommendations; its direct link keeps working (admin rules arrive in M13). |
| BR-DSC-2 | Text search matches the words of the title and description by prefix, case-insensitively, with every word required. It is accent-sensitive for now [Q-27]. Query syntax characters are treated as plain text. |
| BR-DSC-3 | Searching near a point (radius 1 to 100 km, default 25) finds the activity's next session **at a venue within the radius**, and reports the great-circle distance to that venue. Sorting is by soonest session, or by distance. |
| BR-DSC-4 | A parent category includes its sub-categories. `priceMax` compares within one currency and requires `currency`; there is no conversion [Q-26]. `free` means a price of 0. |
| BR-DSC-5 | Recommendations are for explorers only and are rule-based (D-015): upcoming activities with free seats that the explorer has not already booked, ranked by matching their interests, then clubs they follow and have not muted, then being within 25 km of their profile location, then categories they were approved for before, then popularity (seats requested in the last 30 days), then starting soonest. |
| BR-DSC-6 | The club directory lists active clubs, verified or not (the badge shows which); `verifiedOnly` narrows it. A category filter keeps clubs with published activities in that category; a point keeps clubs with an active location in range. |

## 4. Bookings

| ID | Rule |
|---|---|
| BR-BKG-1 | Only `active` explorers can book, and only `scheduled` future sessions of published activities that belong to active, verified clubs. |
| BR-BKG-2 | **Every booking needs club approval.** A new booking is `pending` and holds a seat [Q-02]. |
| BR-BKG-3 | Overbooking is impossible, even under concurrent requests. See the capacity design in DATABASE_DESIGN §8. |
| BR-BKG-4 | An explorer can have at most one active (`pending` or `approved`) booking per session. A booking is for a single seat. |
| BR-BKG-5 | Blocks are between users (BR-SAF-1) and do not affect booking with a club. Explorers cannot block a club. They can unfollow it, mute it, mute the conversation, or report it [Q-13]. |
| BR-BKG-6 | Approving or rejecting needs `bookings.manage` and the booking must be `pending`. Approval issues a random 8-character `ticket_code` from an alphabet without look-alikes (about 40 bits), unique within the session (FD-17). Codes issued before FD-17 are 128 bits, base32-encoded, and stay valid. |
| BR-BKG-7 | The explorer can cancel while the booking is `pending` or `approved` and the session has not started [Q-04]. Club staff can cancel either status until the session ends, with a reason. Any cancellation frees the seat and offers it to the waitlist. |
| BR-BKG-8 | Pending bookings expire automatically when the session starts. An SLA may expire them earlier [Q-02]. |
| BR-BKG-9 | **The explorer's phone number is shown to the club only on approved bookings**, only to staff with `bookings.manage`, and only until the disclosure window closes [Q-17]. *As built in M12:* exports follow the same rule; the phone column needs `bookings.manage` as well as `exports.download` [Q-59]. |
| BR-BKG-10 | Tickets and calendar exports exist only for `approved` bookings. The ICS file contains no phone numbers or emails. |
| BR-BKG-11 | Every status change writes a row to `booking_events`, including the actor (`explorer`, `club`, or `system` for sweeps and cascades), and creates a notification for the other party. *As built in M6:* events and notifications for requests, approvals, rejections and cancellations; expiries notify no one (Q-32, decided). |

### Booking state machine

```mermaid
stateDiagram-v2
  [*] --> pending: explorer requests (seat held)
  pending --> approved: club approves (ticket issued)
  pending --> rejected: club rejects (seat released)
  pending --> cancelled: explorer withdraws / club cancels / session cancelled
  pending --> expired: session starts while pending (system)
  approved --> cancelled: explorer or club cancels / session cancelled (seat released)
  rejected --> [*]
  cancelled --> [*]
  expired --> [*]
  approved --> [*]: session completes (attendance recorded separately)
```

## 5. Waitlists

| ID | Rule |
|---|---|
| BR-WL-1 | A user can join a session's waitlist only when the session is full (`reserved_count = capacity`) and they have no active booking for it. |
| BR-WL-2 | Entries are ordered first-in-first-out by `created_at`. The user's position is computed when requested, not stored. |
| BR-WL-3 | When a seat is released and the waitlist is not empty, the seat goes to the **next waiting entry as an offer**, and the offer holds the seat. If no one is waiting, the seat goes back into the pool. The same applies to seats added by raising the capacity. Seats are not offered when the session can no longer be booked, or within 2 hours of its start: they go back to the pool for direct booking (Q-28, decided). |
| BR-WL-4 | Staff with `bookings.manage` can make an offer manually, but only when a seat is free. A manual offer is not a pre-approval: accepting it still creates a `pending` booking (Q-03, decided). |
| BR-WL-5 | An offer expires after the TTL [Q-03]: 12 hours, and never later than 2 hours before the session starts. When an offer expires or is declined, the seat moves to the next entry. An expired offer cannot be accepted, even before the sweep has run. |
| BR-WL-6 | Accepting an offer creates a `pending` booking that keeps the seat already held [Q-03]. |
| BR-WL-7 | When a session is cancelled or starts, all `waiting` and `offered` entries expire. |

```mermaid
stateDiagram-v2
  [*] --> waiting: join (session full)
  waiting --> offered: seat released (auto) / staff offers
  waiting --> left: user leaves
  waiting --> removed: staff removes
  waiting --> expired: session cancelled or started
  offered --> accepted: user accepts → pending booking
  offered --> declined: user declines → next entry offered
  offered --> expired: TTL elapsed → next entry offered
  accepted --> [*]
  declined --> [*]
  expired --> [*]
  left --> [*]
  removed --> [*]
```

## 6. Attendance

| ID | Rule |
|---|---|
| BR-ATT-1 | Staff with `bookings.manage` can see a session's participants. Participants are the approved bookings. |
| BR-ATT-2 | Attendance can be recorded only for approved bookings, from 1 hour before the session starts until 7 days after it ends, as `present`, `absent` or `excused`. A ticket check-in records `present` with `method = ticket`; the ticket must belong to an approved booking of that session, and checking in twice is harmless. |
| BR-ATT-3 | Announcements go to approved participants as in-app and push notifications. They are not chat messages; for chat messages to participants, see BR-MSG-6. At most 500 characters; allowed until 7 days after the session ends and never for a cancelled session; limited per account per hour. |

## 7. Social and safety

| ID | Rule |
|---|---|
| BR-SOC-1 | Only explorers can follow people and clubs. Following yourself is rejected. Follow and unfollow are idempotent (`PUT` and `DELETE`). |
| BR-SOC-2 | Muting a followed club keeps the follow but stops promotional campaigns and that club's posts from appearing in the feed. |
| BR-SOC-3 | Friends are people who follow each other. Mutual connections are people that both the viewer and the target follow [Q-13]. |
| BR-SAF-1 | Blocking removes follows in both directions and hides each user's profile, posts, comments and stories from the other; they look as if they do not exist (404). New conversations and messages between the two are refused. *As built in M7:* also search, follower, following and mutual lists, counts and avatars; any non-admin account can be blocked; unblocking does not restore follows; blocking never prevents reporting. *M8:* a message thread stays readable (BR-MSG-3), and its messages stay reportable. |
| BR-SAF-2 | Anyone signed in can report a user, post, comment, story, message, club, activity, review or media item, with a reason [Q-33]. If a report concerns content inside a club community, the club's staff with `community.moderate` can see it. |
| BR-SAF-3 | Club staff can resolve community reports by hiding the content or dismissing the report. They can also escalate a report to the platform admins. Only an admin can remove content, or suspend a user or club, across the platform. *As built in M9:* which reports reach a club follows [Q-40]. |
| BR-SAF-4 | Reporters are never revealed to the club or to the reported user. |

### Report state machine

```mermaid
stateDiagram-v2
  [*] --> open
  open --> actioned: club hides content / admin removes content
  open --> dismissed: club or admin dismisses
  open --> escalated: club escalates / auto (target outside a club scope)
  escalated --> actioned: admin removes content / suspends
  escalated --> dismissed: admin dismisses
```

## 8. Community

| ID | Rule |
|---|---|
| BR-COM-1 | Posts are authored by a user. Staff with `community.moderate` can post **as the club** (`acting_club_id`). A post placed inside a club community needs an active membership or a staff role. |
| BR-COM-2 | Visibility can be `public`, `followers` (followers of the author, or of the acting club) or `members` (active members of the community club). *As built in M9:* plus blocks (never for club content), hidden posts for authors and moderators [Q-44], and active authors and clubs; one SQL rule everywhere. |
| BR-COM-3 | Attached media must belong to the author or the acting club. Media is shown only after it is `approved`; until then the post is shown without it. *As built in M9:* the author's own `post` uploads (or the club's), at most 10 [Q-42]; post and story media is visible only through visible content; video metadata is stripped. |
| BR-COM-4 | Staff with `community.moderate` can pin, unpin, hide or unhide posts in their club's community. The author can always edit or delete their own posts. |
| BR-COM-5 | Stories expire after 24 hours [Q-13], and a job purges them. *As built in M9:* followers only; media must be approved first [Q-43]. |
| BR-COM-6 | A membership request is `pending`, or immediately `active` when the club setting `membership_mode` is `open`. Staff approve or reject requests. The requester can withdraw. A member can leave, and staff can remove a member. *As built in M9:* moderators are notified of requests (`membership.requested`) and the person of an approval (`membership.approved`). |
| BR-COM-7 | Likes are idempotent. Comments can be deleted by their author, by the post's author, or by community staff. |

```mermaid
stateDiagram-v2
  [*] --> pending: request (approval mode)
  [*] --> active: join (open mode)
  pending --> active: staff approves
  pending --> rejected: staff rejects
  pending --> withdrawn: requester withdraws
  active --> left: member leaves
  active --> removed: staff removes
```

## 9. Messaging

| ID | Rule |
|---|---|
| BR-MSG-1 | Conversations are direct: explorer to explorer, or explorer to club. Opening a conversation that already exists returns it (`direct_key` is unique). *As built in M8:* clubs start one only with explorers tied to them [Q-35]; a conversation shows in inboxes once it has a message. |
| BR-MSG-2 | On the club side, the conversation is handled by staff with the `messaging` permission. Messages they send carry `sender_club_id`, and read state is shared by the club. |
| BR-MSG-3 | Users who have blocked each other cannot message. Existing threads become read-only. *As built in M8:* opening one answers 404; in an existing thread the other person shows as unavailable. A block never covers a club inbox [Q-34]. |
| BR-MSG-4 | Sending is idempotent per `(sender, client_message_id)`. The body is 1 to 4000 characters, stored as plain text and never rendered as HTML. |
| BR-MSG-5 | The unread count is the number of messages after `last_read_at` that someone else sent. Marking a conversation read is monotonic: it never moves backwards. |
| BR-MSG-6 | **Broadcast:** staff with `messaging` send a message to every approved participant of an activity, or of one session. It is delivered as a message in each participant's conversation with the club, which is created if needed. Recipients who muted their conversation with the club still receive the message, but get no push notification (BR-MSG-7). |
| BR-MSG-7 | A muted conversation still counts unread messages but sends no push or notification. *As built in M8:* unmuted, one unread message notification per conversation at a time [Q-36], never containing the text. |

## 10. Notifications

| ID | Rule |
|---|---|
| BR-NTF-1 | Notifications are created in the same transaction as the business event, through the outbox. Push is sent asynchronously, and only to enabled devices. |
| BR-NTF-2 | Types: `booking.requested`, `booking.approved`, `booking.rejected`, `booking.cancelled`, `waitlist.offered`, `waitlist.offer_expiring`, `membership.requested`, `membership.approved`, `message.received`, `activity.reminder`, `session.changed`, `session.cancelled`, `announcement`, `campaign`, `verification.decided`, `moderation.decided`, `review.replied`. *M13:* `club.suspended`, `club.restored`, `activity.unpublished`, `content.removed` [Q-37]. |
| BR-NTF-3 | Reminders are sent at T-24 h and T-2 h [Q-11], and each is sent only once per booking. *As built in M6:* for approved bookings of scheduled sessions; a reminder whose moment passed before the booking was approved is skipped, and the 24-hour reminder is never sent inside the last 2 hours. A reminder queued for a session that is then cancelled is not pushed; a session that moves is reminded of again for its new time. |
| BR-NTF-4 | Expo tokens that come back with `DeviceNotRegistered` are disabled. Registering the token again re-enables it. *As built in M6:* from push tickets; push receipts are not polled yet. |
| BR-NTF-5 | A user's own actions never notify them. Notification payloads hold only entity IDs and short display text, never phone numbers or emails. |

## 11. Reviews

| ID | Rule |
|---|---|
| BR-REV-1 | A review needs an approved booking for a session that has ended, made by the reviewer, with attendance not recorded as `absent` [Q-14]. There can be one review per booking. *As built in M10:* the club must be active [Q-51]; final once posted [Q-14]; no deadline [Q-53]. |
| BR-REV-2 | The rating is 1 to 5 and the body up to 2000 characters. Clubs can reply once, through staff with `community.moderate`, and can edit the reply. *As built in M10:* the reply shows the club only; the reviewer is notified of the first reply. |
| BR-REV-3 | A club's rating summary is computed from reviews with `active` status. *As built in M10:* suspended authors excluded while suspended; the same summary for every viewer [Q-49, Q-50]. |

## 12. Media and moderation

| ID | Rule |
|---|---|
| BR-MED-1 | An upload starts with a declared purpose, content type and size. These are checked against an allowlist for each purpose, and the server returns a presigned PUT for one exact key, valid for about 10 minutes. |
| BR-MED-2 | On `complete`, the server checks that the object exists and that its size matches, sniffs the magic bytes, and checks the type and limits [Q-12]. On failure the media becomes `failed` and the object is deleted. |
| BR-MED-3 | Public-facing purposes (avatar, logo, cover, post, story, activity cover) move to `pending_moderation`, and a moderation case is opened. The **owner can view their own pending media**; nobody else can until it is `approved`. |
| BR-MED-4 | `verification_document` media is never moderated for public display. Only the club owner and admins can access it. |
| BR-MED-5 | Media is only ever served through short-lived presigned GET URLs, issued after a policy check. Public URLs are never issued, whatever the status. |
| BR-MED-6 | The owner can appeal a `rejected` decision once, which opens a case with `kind = appeal`. An admin's decision on the appeal is final. |

```mermaid
stateDiagram-v2
  [*] --> awaiting_upload: initiate (presigned PUT)
  awaiting_upload --> uploaded: complete
  awaiting_upload --> failed: URL expired (sweep)
  uploaded --> failed: validation fails (object deleted)
  uploaded --> pending_moderation: public purpose
  uploaded --> approved: private purpose (verification docs, owner-only)
  pending_moderation --> approved: admin approves
  pending_moderation --> rejected: admin rejects
  rejected --> pending_moderation: appeal opened
  approved --> deleted: owner deletes / admin removes
  rejected --> deleted: purge after appeal window
```

## 13. Verification and subscription

```mermaid
stateDiagram-v2
  direction LR
  state "Club verification_status" as V {
    [*] --> unverified
    unverified --> pending: submit request
    pending --> needs_info: admin requests info
    needs_info --> pending: club responds
    pending --> verified: admin approves
    pending --> rejected: admin rejects
    rejected --> pending: new request
  }
```

```mermaid
stateDiagram-v2
  direction LR
  [*] --> inactive
  inactive --> active: admin sets (provider TBD, Q-07)
  active --> past_due: admin / provider
  past_due --> active: admin / provider
  active --> canceled: admin / provider
  past_due --> canceled: admin / provider
  canceled --> active: admin / provider
```

## 14. Activity lifecycle

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> published: publish (BR-ACT-2)
  published --> unpublished: club or admin unpublishes
  unpublished --> published: club republishes (not if admin-unpublished)
  draft --> [*]: delete (no bookings)
  published --> archived: archive
  unpublished --> archived: archive
```

*As built in M4:* `archived` exists in the schema, but no endpoint archives (Q-25, decided).

## 15. Campaigns

| ID | Rule |
|---|---|
| BR-CMP-1 | Campaigns need the `campaigns.manage` permission and an active subscription [Q-07]. Types: `announcement`, `promotion` and `activity_reminder`. *As built in M11:* an active club as well (BR-CLB-9); no pricing or quota [Q-07]; promotions go to followers only, and a reminder goes to one upcoming session's participants [Q-56]. |
| BR-CMP-2 | Audiences: `followers` (excluding those who muted the club for promotions), `members`, `past_participants` (approved bookings in the last 12 months), and `session_participants` (one session). Suspended and deleted users are always excluded. *As built in M11:* promotions go to unmuted followers only [Q-16, Q-56]; muted followers still get announcements [Q-54]; accounts awaiting deletion are excluded too [Q-55]; explorers only. |
| BR-CMP-3 | A campaign can be sent immediately (202 Accepted) or scheduled. Delivery is idempotent per recipient (`campaign_deliveries`), and rate limits are TBD [Q-16]. *As built in M11:* push and in-app only, no frequency cap [Q-16]; conditions checked again at delivery, else `failed` [Q-57]. |
| BR-CMP-4 | Only drafts can be edited or deleted. Only scheduled campaigns can be cancelled. *As built in M11:* `cancelled` is final [Q-57]. |

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> scheduled: send with scheduledAt
  draft --> sending: send now
  scheduled --> sending: scheduled time reached
  scheduled --> cancelled: cancel
  sending --> sent
  sending --> failed: unrecoverable error
```

## 16. Administration

| ID | Rule |
|---|---|
| BR-ADM-1 | All `/v1/admin/*` routes require `account_type = admin`. |
| BR-ADM-2 | Every admin write is written to `audit_logs`, inside the same transaction, with the actor, action, target, reason, request ID and redacted metadata. |
| BR-ADM-3 | Suspending and restoring a user or club, unpublishing an activity, and removing content all need a reason, and they notify the affected party. *As built in M13:* a suspended user is told by email (they cannot sign in); clubs and authors get in-app notifications [Q-37]. The reporter is never named. |
| BR-ADM-4 | When an admin views a verification document, the view is audit-logged. |
| BR-ADM-5 | Admins cannot suspend themselves or other admins through the API [Q-15]. |
