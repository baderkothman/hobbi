# Decisions and Open Questions

Status: **Approved 2026-12-23.** You accepted every proposed default in Part A and every Part B record; Q-20 is resolved with Option A. The outcomes of the F0 trials are recorded under **F0 results** below.

This file has two parts:

- **Part A: open questions.** These are product rules the brief leaves undecided. Their *proposed defaults* were **accepted on 2026-12-23** and are now the working rules. Each can still be revisited; a change to a **[schema]** question needs a new migration.
- **Part B: architectural decisions.** These are ADR-style records, all **Accepted**. Any change made after the F0 trials is noted next to the decision.

---

## Part A: Open questions

### Q-01 What is a "club"? [schema]

The brief lists Club as an *account type*, yet a club also has owners and invited managers, posts, receives messages, and can be followed.

- **Proposed default:** a club is an **organization entity** (`clubs`). People sign in with a user account that has `account_type = club`. That account registers one or more clubs and acts on their behalf through `club_staff` (role `owner` or `manager`, plus permissions). Follows, messages and posts point at the `clubs` row, not at a login.
- **Alternative:** one login per club with no managers. This contradicts "invite and remove club managers".
- **Sub-questions:**
  - (a) Can one club account manage several clubs? Default: yes.
  - (b) Can an explorer account also be a club manager? Default: **no**, so the personas stay separate. A person who wants both uses two accounts.
  - (c) Do club accounts need the 18+ check? Default: yes, the same date-of-birth rule as explorers.

### Q-02 Does a *pending* booking hold a seat? [schema]

- **Proposed default:** **yes.** Seats are held by `pending` and `approved` bookings and by an open waitlist offer. A session is "full" when held seats equal capacity, and that is when the waitlist opens.
- The alternative is that only approved bookings hold seats. Requests could then exceed capacity, so a club approving the 11th request on a 10-seat session would fail at approval. That is worse for explorers.
- **Follow-up:**
  - Does a pending request expire if the club never answers? Default: it expires automatically when the session starts. An SLA, for example 48 h, is **TBD**.

### Q-03 Waitlist offer rules

- **Proposed default:**
  - Offers go first-in-first-out.
  - An offer holds the seat for **12 h**, or until 2 h before the session starts, whichever comes first. Both values are TBD.
  - Accepting an offer creates a **pending** booking that keeps the held seat. This preserves "every booking requires club approval".
  - **TBD:** should a manual offer from a club count as pre-approval? **Decided (M5): no, the default.** Accepting any offer creates a `pending` booking.

### Q-04 Cancellation rules

- **TBD:** the explorer cancellation cutoff, for example "no cancel within X h of start". Default: explorers may cancel any time before the session starts.
- Club cancellations require a reason.
- There are no fees or refunds, because payment happens off-platform.

### Q-05 Age verification

- **Proposed default:** the user declares a date of birth at registration, and the server checks it is 18+ against today's date in UTC. No document check.
- **TBD:** is self-declaration acceptable legally in your target markets?

### Q-06 Markets, locale and currency [schema]

**TBD** for each of these, because they decide the defaults below:

- Which countries and languages?
- Is there a single currency or several?
- Is right-to-left text needed?

- **Proposed default:** store money as integer minor units plus an ISO-4217 currency on each activity.
- Full-text search uses the PostgreSQL `simple` configuration, which is language-neutral. A per-language stemmer can be added later.
- Times are stored in UTC, together with the venue's IANA time zone.

### Q-07 Subscription billing (brief: do not invent) [schema-light]

Billing provider, pricing, trial and grace rules are all **TBD**.

- **Proposed default for now:**
  - `club_subscriptions` holds the status: `inactive | active | past_due | canceled`, `current_period_end`, `cancel_at_period_end`, and nullable `provider` and `provider_ref`.
  - Until a provider is chosen, **only admins set the status**, and each change is audit-logged.
  - Clubs can read their own status.
  - There are no self-serve checkout, cancel or webhook endpoints until a provider is decided.
- **Which club actions need an `active` subscription?**
  - The brief says "No free club plans" and "No feature-based plan restrictions". The proposal reconciles those rules as follows: **an active subscription is required to *operate* as a club**, which means publishing activities, accepting bookings on newly published activities, campaigns, analytics and exports.
  - Only **onboarding** steps are exempt, so a club can prepare before paying: registering, editing the profile, adding locations, inviting managers and submitting verification.
  - There is a single plan and no tiers, so every paying club gets every club feature.
  - **TBD:** confirm this reading, or say which onboarding steps should also require payment.
  - **What happens to published activities when a subscription lapses:** TBD. Default: they stay visible, existing bookings are honoured, and the club cannot publish anything new.

### Q-08 "Account deletion and cancellation"

- **Interpretation:** the user requests deletion. The account enters `pending_deletion` for a grace period, during which the user can cancel the request. When the period ends, the account is anonymized.
- **TBD:**
  - The grace period. Default: 14 days.
  - Whether "cancellation" instead meant cancelling a club subscription. That is covered by Q-07.

### Q-09 Data retention (brief: do not invent legal periods)

**TBD, needs legal review.** Proposed defaults, used only as placeholders:

- **Anonymized:** deleted users' bookings and reviews. Clubs keep their history; the author shows as "Deleted user".
- **Deleted:** deleted users' posts, comments and stories, together with their media objects.
- **Messages:** kept for the other participant, with the sender anonymized.
- **Audit logs:** kept for the period legal sets.
- **Verification documents:** kept for the period legal sets after a decision, then purged.
- **Rejected media:** objects purged after the appeal window.
- **TBD:** how long the appeal window is.

### Q-10 Email provider

Password reset and manager invitations need email delivery.

- **Proposed default:** `@nestjs/mail` with an SMTP transport. In development the transport logs messages instead of sending them. Optionally, a Mailpit container can be added to the compose file.
- **TBD:** the provider for hosted environments, for example Resend, Postmark or SES.
- **TBD:** must users verify their email before they can book?

### Q-11 Push notifications

- **Proposed default:** the **Expo Push Service**, called over HTTPS with `fetch`. No SDK and no Firebase or APNs keys on the server; EAS manages the credentials.
- **TBD:** do you confirm Expo push? **Implemented in M6 with this default** (`PUSH_TRANSPORT=expo` in production).
- **TBD:** activity reminder timing. Default: 24 h and 2 h before the session. **Implemented in M6 with this default** (BR-NTF-3).

### Q-12 Media processing scope

- **Proposed default for v1:**
  - Validate the declared type, the magic bytes (read from a range request on the object), the size limit and the image dimensions.
  - **No transcoding or re-encoding.** Re-encoding and EXIF stripping need `sharp`, which `pnpm-workspace.yaml` currently blocks (`allowBuilds.sharp: false`). Allowing it is a decision for you to make.
  - Video is checked for container type, size and duration only.
- **TBD:**
  - Size and duration limits. Defaults: 10 MB per image; 100 MB and 60 s per video.
  - Is EXIF and GPS stripping required? It is a **privacy-relevant** decision.
  - Is moderation manual (an admin queue) or partly automated? Default: manual only. No AI moderation is added, following the root `AGENTS.md`.

### Q-13 Social and visibility rules

Each item is a proposed default:

- **Profiles:** all are public, and following needs no approval. Private accounts are **TBD**.
- **Friends:** two people who follow each other.
- **Mutual connections:** people whom both the viewer and the other person follow.
- **Messaging between explorers:** allowed between any two explorers, unless either has blocked the other. **TBD:** should it require a mutual follow?
- **Post visibility:** `public`, `followers` or `members`, where `members` applies only to posts inside a club community.
- **Stories:** expire after 24 h.
- **Blocking:** only users can be blocked, not clubs. Explorers manage clubs by unfollowing, muting or reporting them. **TBD:** do you want explorers to be able to block a club?
- **Club membership:** clubs choose `open` (joins immediately) or `approval`.
- **TBD:** what does membership unlock beyond members-only posts? For example, members-only activities.

### Q-14 Reviews

- **Proposed default:** an explorer may review only an **approved** booking, after the session has ended. If attendance was recorded as `absent`, the review is blocked.
- Each booking can have one review, editable for 7 days.
- A club can post one reply, which it can edit.
- **TBD:** whether explorers can delete their reviews, and whether a "verified attendance" badge is needed.
- **As built in M10:** the endpoint inventory has only `reviews.create`, so a review is **final once posted**: no editing and no deletion by its author, as archiving was handled in Q-25. The 7-day edit needs an inventory change (a new operation), as does author deletion. No "verified attendance" badge: every review already rests on an approved, ended booking not marked absent.

### Q-15 Admin tiers and bootstrap

- **Proposed default:** a single `admin` role. "Escalate" marks a moderation case as escalated and puts it in a separate queue.
- The first admin is created with a **CLI seed command**. There is no API endpoint that grants admin rights.
- **TBD:** whether you need admin sub-roles, such as moderator versus superadmin.

### Q-16 Campaign limits

- **TBD:** whether there are anti-spam limits, for example the maximum promotional campaigns per club per week, and whether promotions need opt-in consent from explorers.
- **Proposed default:**
  - Promotional campaigns go only to followers who have not muted the club, and only as push and in-app notifications.
  - Email campaigns are out of scope.
- **As built in M11:**
  - Push and in-app only, no email.
  - **No frequency cap** per club. None is invented; only the global request limit applies to `campaigns.send`, which API_STANDARDS §12 does not single out.
  - **Consent: following a club counts as opting in to its promotions; muting or unfollowing opts out.** Whether promotions need an explicit opt-in is a legal question under EU rules (ePrivacy and GDPR) and **needs legal review**; it is not settled here.

### Q-17 Phone disclosure window

- **Proposed default:** a club sees an explorer's phone number only for **approved** bookings, and only staff with the `bookings.manage` permission. It stays visible until 7 days after the session ends; the period is TBD.

### Q-18 Club manager permission set [schema]

The proposed permissions are in [RBAC_MATRIX.md](RBAC_MATRIX.md#club-staff-permissions). **TBD:** can owners delegate `staff.manage`? Default: no, owner only.

### Q-19 Ownership transfer

This is not in the brief. **Proposed default:** out of scope for v1. A club has exactly one owner, and an admin can reassign it through a support process.

### Q-20 Mobile lint setup (found during the audit)

`apps/mobile` has a `lint` script but no ESLint configuration. When `expo lint` runs, it sets ESLint up itself: it adds `eslint` and `eslint-config-expo` and writes `eslint.config.js`. This happened during the baseline run and was reverted.

- **Option A (proposed):** accept Expo's standard ESLint setup in `apps/mobile` as a small, separate scaffold fix that you approve. This touches only mobile tooling, not the UI.
- **Option B:** leave mobile as it is, and exclude it from `pnpm lint` in CI.

### Q-21 Category catalogue (raised in M1)

Categories are product content the brief does not list. Because `db:seed` never runs in production and the API has no admin category endpoints, the catalogue ships as a reviewed **data migration** (`apps/api/drizzle/0002_seed_category_catalogue.sql`). Every environment therefore gets the same ids and slugs.

- **Proposed:** 12 flat categories: Sports, Outdoors & Adventure, Fitness & Wellness, Dance, Music, Arts & Crafts, Food & Drink, Games, Learning & Languages, Technology, Social & Community, Volunteering. The names are in English only (Q-06).
- **TBD:** please confirm or replace the list, and say whether you want subcategories. The schema already supports them through `parent_id`. Changes ship as new migrations; ids are never reused.

### Q-22 Changing the email address (raised in M1)

The brief and the endpoint inventory have no "change email" operation, and doing it safely needs a confirmation link sent to the new address. **Proposed:** out of scope until email verification is decided (Q-10). `PATCH /v1/me` does not accept `email`.

### Q-23 Location metadata in uploads (raised in M2)

Approved media is served byte-for-byte, so EXIF and GPS metadata in phone photos is visible to anyone who can see the image.

- **Decided (2026-12-24): strip all metadata except the Orientation tag. Implemented in M2.** On upload completion, images are rewritten losslessly (`strip-metadata.ts`), before moderation and before anyone can download them. What gets removed:
  - **JPEG:** every APPn segment except JFIF, ICC and Adobe, plus comments and anything after the primary image (for example MPF secondary images). Orientation is re-written as a 26-byte EXIF block.
  - **PNG:** `eXIf`, `tEXt`, `zTXt`, `iTXt`, `tIME`, and any data after `IEND`.
  - **WebP:** the `EXIF` and `XMP ` chunks, with the VP8X flags and RIFF size fixed.
  - **Fail-closed:** an image whose structure cannot be walked is rejected rather than stored with its metadata.
  - **Video:** QuickTime and MP4 metadata, such as location atoms, is handled when video purposes open in M9.
- **Alternatives:** strip GPS only, keeping camera details; or keep everything, which is today's behaviour.

### Q-24 Deleting an account that owns a club (raised in M3)

A club needs an owner. Ownership transfer is out of scope (Q-19), and no admin endpoint reassigns it.

- **Decided (2026-12-24), implemented:** `POST /v1/me/deletion` answers 409 `OWNS_CLUBS` while the account owns any club. The owner must have support transfer or close the club first. This covers BR-ACC-9, which concerned owners with future bookings, more broadly.
- Anonymizing a **manager** removes their manager seats and revokes pending invitations sent to their address. Club-owned media (logo, cover, verification documents) stays with the club.

### Q-25 Archiving activities (raised in M4)

BR-ACT-4 says published and unpublished activities are archived rather than deleted, but the endpoint inventory has no archive operation.

- **Decided (2026-12-24): the default, as built.** No archive endpoint. `DELETE /v1/activities/{id}` answers 409 `ACTIVITY_NOT_DRAFT` for anything but a draft, and the club unpublishes instead. The schema already has the `archived` state, and archived activities cannot be edited or scheduled.
- **Not chosen (can be revisited):** `POST /v1/activities/{activityId}/archive`, where archived activities would leave the club's default list but keep their history for bookings and reviews.

### Q-26 Price filter and currencies (raised in M4)

Activities carry their own ISO-4217 currency (Q-06). A maximum price only makes sense within one currency.

- **Decided (2026-12-24): the default, as built.** `priceMax` requires `currency` (400 otherwise) and keeps activities priced in that currency at or below it. There is no conversion. `free=true` works across currencies.
- **Revisit with Q-06:** if Hobbi is single-currency, `currency` can default to it.

### Q-27 Accent-insensitive search (raised in M4)

Search uses PostgreSQL's `simple` configuration (Q-06): lower-cased, but accents count, so `kezmuves` does not find `Kézműves`.

- **Decided (2026-12-24): the default, as built.** Accent-sensitive.
- **Option:** the `unaccent` extension, which ships with `postgres:17` and is available on Neon, wrapped in an immutable function inside the generated `search_vector` columns and applied to the query. It is a migration with no API change, to revisit with the language decision in Q-06.

### Q-28 Seats freed close to the start (raised in M5)

Q-03 ends offers 2 hours before the session starts. BR-WL-3 does not say what happens to a seat freed after that point.

- **Decided (2026-12-24): the default, as built.** The seat is not offered and goes back to the pool, so anyone, waiting people included, can book it directly until the session starts. The same applies when the session cannot be booked at the moment (for example, the club lost verification). Waiting entries stay `waiting` until the start.
- **Alternative:** keep offering with a short deadline (for example 15 minutes), at the risk of seats staying empty because nobody answers in time.
- The cutoff stays configurable (`WAITLIST_OFFER_CUTOFF_HOURS`).

### Q-29 Seats held by pending requests (raised in M5)

A `pending` booking holds a seat (Q-02), and a club may take until the session starts to answer. Nothing limits how many pending requests one explorer can hold, so a few accounts could block a session without the club noticing.

- **Decided (2026-12-24): the default, as built.** No limit and no SLA: pending requests expire at the session start, and clubs see their queue oldest first.
- **Options:** a cap on active bookings per explorer, or an SLA that expires a pending request after, say, 48 hours (Q-02's follow-up). Both are one setting plus the sweep.
- Either option can be added later as a setting plus a sweep step.

### Q-31 Reminder before a waitlist offer expires (raised in M6)

BR-NTF-2 lists `waitlist.offer_expiring`, but nothing defines when it is sent.

- **Decided (2026-12-24): the default, as built.** Not produced; the type exists. The offer notification already says the seat is waiting, and the deadline is in the entry (`offerExpiresAt`).
- **Option:** one reminder when a set time (for example 2 hours) remains, sent once per offer by the reminders sweep through `notification_keys`.
- Can be added later through the reminders sweep.

### Q-32 Notifications for expiries (raised in M6)

BR-BKG-11 asks for a notification on every booking status change. Two changes happen without anyone acting: a pending booking that expires at the session start, and a waitlist offer that lapses. BR-NTF-2 has no type for either.

- **Decided (2026-12-24): the default, as built.** No notification for these two. `booking_events` records both (actor `system`), and the explorer sees the new status in the app.
- **Option:** add a `booking.expired` type, and one for a lapsed offer. It is an enum migration plus two producers in the existing sweeps.
- Can be added later.

### Q-33 Report reasons (raised in M7)

BR-SAF-2 asks for a reason, but no list of reasons exists.

- **Decided (2026-12-24): the default, as built.** `spam`, `harassment`, `hate`, `violence`, `sexual_content`, `scam`, `impersonation`, `other`. `other` requires a description; any reason can have details of up to 1,000 characters.
- Changing the list later is an enum migration plus the contract (values are append-only).

### Q-34 Blocking a club account, and the club inbox (raised in M7)

Q-13 says clubs cannot be blocked. A club *account*, the person behind a club, can be blocked like any user (M7). From M8, staff reply to explorers through the club's inbox.

- **Decided (2026-12-24): the default.** A block covers that person's own profile and their direct messages, not the club's inbox. A message the blocked staff member sends as the club still arrives, because the club is not blocked. The explorer can mute, unfollow or report the club instead.
- **Related:** accounts awaiting deletion cannot block or report during the grace period (BR-ACC-8's restricted session). In M7 they are invisible to everyone, so it does not matter yet; with messaging it will.

### Q-35 Clubs starting conversations (raised in M8)

RBAC lets staff with `messaging` open a conversation as the club (`asClubId`), but nothing says with whom. Unrestricted, a club could cold-message any explorer, which overlaps campaigns (M11) and invites spam.

- **Decided (2026-12-24): the default, as built.** A club can start a conversation only with an explorer who follows it, or who has booked or joined a waitlist for one of its sessions. Explorers can always start one with a club, and an existing conversation can always be continued.
- **Options:** no restriction; or followers only; or bookers only.
- Changing it later is one query in `MessagingService.hasTie`.

### Q-36 How many message notifications (raised in M8)

BR-NTF-2 has a `message.received` type, but a busy chat would add one notification, and one push, per message.

- **Decided (2026-12-24): the default, as built.** One *unread* `message.received` notification per conversation and recipient. Further messages raise the unread count but add no notification or push until that notification is read. Marking the conversation read also marks its message notifications read. The text names the sender (the person, or the club) and never contains the message, because people type phone numbers (BR-NTF-5).
- **Options not taken:** one notification per message; or push only, with no entry in the notifications list.

### Q-37 How people learn about admin actions (raised in M13)

BR-ADM-3 says suspensions, restores, unpublishing and content removal notify the affected party, but BR-NTF-2 has no types for them, and a suspended user cannot sign in to read an in-app notification (push skips suspended accounts too).

- **Decided (2026-12-24): the default, as built.**
  - A suspended or restored user is told by **email**, with the reason.
  - Club staff, activity managers and content authors get **in-app notifications** (and push) of four new types appended to BR-NTF-2: `club.suspended` and `club.restored` (every staff member), `activity.unpublished` (staff with `activities.manage`), and `content.removed` (the author, or the club's staff who manage that content).
  - Texts carry the admin's reason and never name the reporter (BR-SAF-4).
- **Options not taken:** in-app only (a suspended user learns nothing until restored); or email for everything.

### Q-38 What removing reported content does (raised in M13)

- **Decided (2026-12-24): the default, as built.**
  - **A message** is marked removed (`removed_at`, `removed_by`). Participants see `removed: true` with an empty body, and open apps get `message.removed`. The text stays in the database for admin review and can no longer be reported.
  - **Media** is deleted, as when its owner deletes it: detached wherever it is used, and its stored objects removed.
  - **An activity** is unpublished and locked (`unpublished_by_admin`), as with `admin.unpublishActivity`.
  - **A user or a club** is suspended.
  - Every open report about the same target becomes `actioned`. `suspendAuthor` also suspends whoever is responsible: the person, or the club for club content.
- **Retention:** how long removed message text is kept waits for Q-09.

### Q-39 Bookings of a suspended explorer (raised in M13)

BR-ACC-7 does not say what happens to the bookings of a suspended explorer.

- **Decided (2026-12-24): the default, as built.** They are kept, as BR-CLB-9 keeps a suspended club's bookings. Clubs still see the person as a participant; seats are not released.
- **Option not taken:** cancel their future bookings and waitlist entries at suspension (`cancelled_by = system`), which a restore would not undo.

### Q-40 Who handles reports about community content (raised in M9)

BR-SAF-2 and BR-SAF-3 let club staff resolve reports about content in their community, but do not say which reports those are.

- **Decided (2026-12-24): the default, as built.**
  - **To the club (`open`, with `club_id`):** a post inside a club community, or a comment on one, written by a person.
  - **To the admins (`escalated`, no club):**
    - content the community's own club wrote, because a club never judges itself (BR-SAF-4);
    - stories, which belong to no community;
    - personal posts outside any community.
  - **The admins' queue** is every `escalated` report plus `open` reports without a club. An escalated report stays visible to the club, read-only.

### Q-41 Club content when the person who wrote it is deleted (raised in M9)

Q-09 deletes a deleted person's posts, comments and stories.

- **Decided (2026-12-24): the default, as built.** content made **as a club** belongs to the club and stays, as club messages do (M8). Personal content goes, with its media.

### Q-42 Community content limits (raised in M9)

- **Decided (2026-12-24): the default, as built.**
  - **Posts:** up to 5000 characters and up to 10 images or videos.
  - **Comments:** 1 to 2000 characters.
  - **Story captions:** up to 200 characters.
  - **Pinned posts:** at most 3 per community.
  - **Media** is attached when posting and cannot be changed later; editing covers the text and visibility.

### Q-43 Stories (raised in M9)

- **Decided (2026-12-24): the default, as built.**
  - **Who sees them:** followers of the person, or of the club for club stories, plus the club's staff, and the author. Anonymous callers see none.
  - **Media in moderation:** a story can be published before its media is approved, but only its author sees it until then.
  - **Expiry:** 24 hours after publishing, whatever the moderation. Expired stories are deleted with their media every 10 minutes (with `JOBS_ENABLED`).
  - **Muted clubs** are left out of the story list, as from the feed (BR-SOC-2).

### Q-44 Hidden posts and the author (raised in M9)

- **Decided (2026-12-24): the default, as built.**
  - A hidden post stays visible to its author, marked `status: hidden`, and to the community's moderators; it is hidden from everyone else.
  - Hiding also unpins it.
  - Removed content (`removed`, by admins) is shown to no one.
- **No notifications for likes and comments:** BR-NTF-2 has no type for them, so none are sent.

### Q-45 Moderators and blocks inside their community (raised in M9)

Q-34 says a block between people never covers a club. In a community, moderation acts for the club too: if personal blocks or follower-only visibility applied to moderators, a member could post where the moderators cannot see, and block every staff account to dodge moderation.

- **Decided (2026-12-24): the default, as built.**
  - The community's moderators (owner, or `community.moderate`) see every post and comment in it that is not `removed`, whatever its visibility and whatever blocks they are part of.
  - They see the author's name and avatar.
  - This is the M9 exception to the M7 rule that a blocked person looks absent, as read-only threads were the M8 exception (BR-MSG-3).
  - Outside their community, moderators are ordinary viewers.

### Q-46 A removed member asking to rejoin (raised in M9)

- **Decided (2026-12-24): the default, as built.**
  - In an `open` club, a person the moderators removed goes through approval if they ask again; otherwise removal would undo itself.
  - A person who left on their own rejoins as before.

### Q-47 Deleting content that has been reported (raised in M9)

- **Decided (2026-12-24): the default, as built.**
  - Authors may delete their posts and comments, even while reports about them are open. The content is then gone, and the admin view shows `exists: false`.
  - Messages cannot be deleted by their authors (M8), so their reports always keep the text.
  - Keeping reported content for review would be a retention rule; revisit together with Q-09 (legal review).

### Q-48 What muting a club covers (raised in M9)

BR-SOC-2: muting a followed club stops "that club's posts" from appearing in the feed.

- **Decided (2026-12-24): the default, as built.**
  - Posts **made as the club**, and its stories, leave your feed.
  - Posts by people in its community still appear if you follow those people or are a member. A muted club no longer brings its community into your feed by itself.
- **Option not taken:** mute the whole community (the first version built in M9).

### Q-49 Reviews, blocks and reports (raised in M10)

- **Decided (2026-12-24): the default, as built.**
  - **The rating summary is the same for everyone.** Signed-in viewers do not see, in the list, reviews by someone in a block with them; the summary still counts those reviews. This is the exception to the M7 rule that counts match what the viewer sees: a club's rating should not change with who is looking.
  - **The club's moderators see every review of their club** in the list, whatever the blocks (Q-45 applied to reviews). Otherwise someone could block every staff account and leave a review nobody at the club could find or answer; listing is how a club learns of new reviews, since BR-NTF-2 has no type for it.
  - **Reports about reviews always go to the admins**, even when the reviewed club's own staff file them: a club never judges reviews of itself.

### Q-50 Reviews by suspended and deleted authors (raised in M10)

- **Decided (2026-12-24): the default, as built.**
  - **Suspended authors (BR-ACC-7):** their reviews leave the list and the summary while they are suspended, and come back on restore.
  - **Anonymized authors (Q-09):** their reviews stay, shown with `author: null` ("Deleted user"), and still count.

### Q-51 Reviews and suspended clubs (raised in M10)

- **Decided (2026-12-24): the default, as built.** a suspended club takes no new reviews (404, as elsewhere for hidden clubs), its staff cannot reply (422), and its reviews are hidden with the club (404).

### Q-52 Your own removed reviews (raised in M10)

- **Decided (2026-12-24): the default, as built.** `reviews.listMine` lists reviews removed by Hobbi with `status: removed` and no text, so the author knows why the booking's one review slot is used.

### Q-53 How long after a session a review can be written (raised in M10)

BR-REV-1 sets when reviews open, not when they close.

- **Decided (2026-12-24): the default, as built.** no deadline.
- **Option not taken:** close reviews a fixed time after the session ends (for example 30 days).

### Q-54 Muted followers and campaigns that are not promotions (raised in M11)

BR-SOC-2 and Q-48 say muting a club stops its **promotions**. BR-CMP-2 names muting only for the `followers` audience.

- **Decided (2026-12-24): the default, as built.** muted followers are left out of promotions, which go to followers only (Q-16, Q-56). An `announcement` to followers still reaches them. Activity reminders go to session participants, so muting does not apply.
- **Option not taken:** leave muted followers out of every campaign.

### Q-55 Accounts awaiting deletion and campaigns (raised in M11)

BR-CMP-2 always excludes suspended and deleted accounts, and says nothing about accounts awaiting deletion.

- **Decided (2026-12-24): the default, as built.** they are excluded too. Campaigns reach active explorer accounts only.

### Q-56 Which types go to which audiences (raised in M11)

- **Decided (2026-12-24): the default, as built.**
  - **A `promotion` goes to `followers` only**, as Q-16's accepted default says. Following is the opt-in, so members or past participants who do not follow (or muted) never get promotions.
  - An `activity_reminder` concerns one upcoming session and goes to its participants (`session_participants` with `sessionId`). It cannot be scheduled at or after the session's start.
  - `announcement` can go to any audience.
  - `sessionId` is given only with `session_participants`; the session must be the club's and not cancelled.
  - An optional `activityId` must be the club's.
  - Titles are up to 80 characters and texts up to 500, the sizes notifications keep.

### Q-57 Cancelled and failed campaigns (raised in M11)

- **Decided (2026-12-24): the default, as built.**
  - `cancelled` is final: a cancelled campaign cannot be sent again. Make a new draft instead.
  - **At delivery, the conditions are checked again** before every batch. If the club was suspended, its subscription is no longer active, the session was cancelled, or (for a reminder) the session has already started, the campaign ends `failed` with the reason. People reached by earlier batches keep their notification, and `recipientCount` says how many. It is not retried; a new draft can be sent once things are fixed.
  - **Anonymization** deletes a person's delivery rows; the campaign's recipient count stays as it was.

### Q-58 What the analytics count (raised in M12)

- **Decided (2026-12-24): the default, as built.**
  - **Days are UTC.** Ranges are whole days, `to` included, at most 366 days.
  - **Booking figures are by event time.** "Requested" means created in the range. Approved, rejected, cancelled (split by the explorer, the club or the system) and expired come from the recorded status changes in the range.
  - **Session figures cover sessions starting in the range.** Fill rate is approved bookings ÷ capacity, without cancelled sessions.
  - **Attendance rate** is present ÷ (present + absent). Excused is left out.
  - **Participants:** unique, repeat (two or more), new (their first approved booking with the club falls in the range) and returning.
    - **Counts only.** No ages, cities or other demographics, which would identify people in small groups.
    - Anonymized and suspended people still count: these are past events.
  - **Followers:** the total now, how many muted, and new follows per day. **Unfollows are not recorded**, so there is no loss or net figure; that would need a follow history table.
  - **Reviews** follow BR-REV-3 (active, authors not suspended).

### Q-59 What exports contain (raised in M12)

- **Decided (2026-12-24): the default, as built.**
  - **Phone numbers (BR-BKG-9, Q-17):**
    - The `phone` column exists only when the person exporting also holds `bookings.manage`.
    - A cell is filled only for an approved booking within `PHONE_DISCLOSURE_DAYS` (7) of its session's end.
    - The same rule applies to the participants export.
    - Never email addresses.
  - **Names reach export-only staff:** the bookings and participants files carry explorer names, in every booking status, for anyone with `exports.download`. The booking screens show who booked only to staff with `bookings.manage` (M5). Giving names to exporters is the purpose of the permission, so it is kept; phone numbers stay gated as above.
  - **Followers:** public fields only (display name, username, followed at), exactly as `social.listClubFollowers` shows them to the person exporting. People in a block with them are left out, so two staff members' files can differ from each other and from the follower count.
  - **Files:**
    - UTF-8 with a byte-order mark (so Excel shows accented names correctly), RFC 4180 quoting, CRLF.
    - Cells that start with `=`, `+`, `-`, `@`, a tab or a carriage return get a leading `'` (OWASP). That includes phone numbers (`'+36…`); Excel hides the apostrophe, other tools may show it.
    - Built in memory: bookings and participants are bounded by the range, and followers are the whole list (v1).
  - **Every export is audit-logged** (filters, row count, whether phones were included) in the same transaction as the read: no file leaves without its record.
  - **Suspended clubs** keep access to their own analytics and exports (BR-CLB-9 pattern); an inactive subscription closes both (Q-07).

### Q-60 Swagger UI in production (raised in Phase 4)

`SWAGGER_ENABLED` defaults to `true`, so a production deployment serves `/docs` and `/docs/openapi.json` publicly (verified in the Phase 4 production-mode boot). The document holds no secrets (it is generated secret-free and checked in), but it maps the whole API for anyone.

- **Decided (2026-12-24): the default, as built.** Served in every environment; any deployment can set `SWAGGER_ENABLED=false` to turn it off.
- **Option not chosen:** off by default in production.

### Q-30 Seats held during the deletion grace period (raised in M5)

During the 14-day grace period (BR-ACC-8) the restricted session allows only the profile, cancelling the deletion, sign-out and sessions. An explorer who requested deletion therefore cannot cancel bookings or leave waitlists, and keeps holding those seats until anonymization releases them. Clubs keep seeing them as participants.

- **Decided (2026-12-24): the default, as built.** Seats are released at anonymization; BR-ACC-8 is unchanged.
- **Options:**
  - release future bookings and waitlist entries when deletion is requested (the anonymization step, run earlier; not undone if the deletion is cancelled);
  - allow `bookings.cancel` and `waitlists.removeEntry` in the restricted session;
  - leave it as is (chosen).

---

## Part B: Architectural decisions

### D-001 Contract source of truth: Zod schemas, then OpenAPI, then generated types and client. *Accepted*

**Verified in installed packages:**

- `zod@4.6.7` implements Standard JSON Schema, including the `openapi-3.0` target (`zod/v4/core/standard-schema.d.ts`).
- `@nestjs/swagger@12.2.0` includes `StandardSchemaOpenApiConverter` and accepts `standardSchema` on response decorators.
- `@nestjs/common` ships `StandardSchemaValidationPipe`.

**Pipeline:**

1. Request and response schemas are written once, as Zod, in `@hobbi/validation`. That package depends only on `zod`, so it is portable to web and React Native.
2. The API validates requests with `StandardSchemaValidationPipe`. It **parses responses through their Zod output schema**, which also strips unlisted fields and stops sensitive columns from leaking.
3. Swagger builds `openapi.json` from the same schemas. `pnpm --filter api openapi:export` writes it without connecting to a database.
4. `openapi-typescript` generates `@hobbi/types`. `@hobbi/api-client` wraps `openapi-fetch`, which needs only `fetch` and so works in Next.js and Expo.
5. CI regenerates the document and types, then runs `git diff --exit-code`. Any contract drift fails the build.

**Why:** there is a single source and no hand-maintained duplicate models. `class-validator` DTOs would need a second set of Zod schemas for the clients.

**Risk:** how faithfully Zod converts to OpenAPI for unions, dates and examples is **unproven until the F0 spike** (see the roadmap). **Fallback:** class-validator DTOs as the source, with Zod derived from the generated OpenAPI.

### D-002 Sessions: cookie for web, short JWT plus rotating refresh token for native, all revocable. *Accepted*

- Use `@nestjs/authentication`, which is first-party. Verified from its documentation:
  - It hashes passwords with `node:crypto` scrypt, so no native build is needed and the `allowBuilds` policy is respected.
  - **Web:** the `__Host-sid` cookie (HttpOnly, Secure, SameSite=Lax) is stored server-side as a SHA-256 hash, with idle and absolute TTLs.
  - **Native:** JWT bearer access tokens with a TTL of about 15 min, plus **rotating refresh tokens** stored hashed. The client keeps them in `expo-secure-store`.
  - Revocation covers a single session, every session, and every session after a password reset.
- Persistence uses a Drizzle store in our schema.
- **Risks:**
  - The package is new: v1.1.0 was released 2026-12-22.
  - Its built-in routes must fit `/v1/auth/*`, our Swagger tags and our error format.
  - The **F0 spike** checks both. The fallback is a small in-house module with the same model, using scrypt and opaque hashed tokens.

### D-003 Authorization: deny by default, policies, and checks on the resource. *Accepted*

- `@nestjs/authorization` registers a global guard that denies by default, plus `@Policy()` classes.
- Roles are data: `account_type`, `club_staff.role` and `permissions`.
- Every club-scoped operation **resolves the club from the resource itself**, for example booking → session → activity → club. It never trusts a `clubId` taken from the request alone. That prevents cross-club access.
- A missing resource and a resource the caller may not see both return **404**, so IDs cannot be enumerated. A resource the caller can see but not change returns **403**.

### D-004 Transactions and booking capacity. *Accepted*

- Transactions are explicit: `db.transaction(async (tx) => …)`, with `tx` passed into the repository functions. There is no CLS or ambient transaction.
- The isolation level is READ COMMITTED. Correctness comes from **atomic conditional updates and constraints**, not from SERIALIZABLE.
- Capacity uses one denormalized counter, `activity_sessions.reserved_count`. It is guarded by `CHECK (reserved_count BETWEEN 0 AND capacity)` and only ever changed with a conditional `UPDATE … WHERE reserved_count < capacity RETURNING`, inside the same transaction as the booking insert. The full design is in [DATABASE_DESIGN.md](DATABASE_DESIGN.md#booking-capacity-enforcement).
- **Why the counter is justified:** it makes the invariant enforceable in a single statement, with no table locks. A reconciliation query in the tests asserts that the counter equals the number of seat holders.
- Every transaction that touches seats takes the session row lock first, so locks are always acquired in the same order (DATABASE_DESIGN §8). Transactions that fail with a deadlock (`40P01`) or serialization error (`40001`) are retried, at most 3 times with jittered backoff.
- Duplicate bookings, follows and memberships are prevented by unique and partial-unique indexes.

### D-005 Drizzle setup. *Accepted*

- Keep the installed `drizzle-orm@0.45.4` (stable) and `drizzle-kit@0.31.11`, with `pg`.
- **Do not** add `@nestjs/drizzle`. It is at 0.0.2, its documentation targets the Drizzle v1 RC, and it adds only a provider token. A 20-line `DatabaseModule` does the same job.
- Migrations are written with `drizzle-kit generate`, reviewed, committed, and applied by `db:migrate` as a deliberate deploy step. Nothing runs at application startup, and `push` is never used.
- Primary keys are `uuid` with the `gen_random_uuid()` default. Ordering and cursors use `(created_at, id)`.

### D-006 Neon connection strategy. *Accepted*

- **Runtime:** a `DATABASE_URL` pointing at the Neon *pooled* endpoint (PgBouncer, transaction mode), with `sslmode=verify-full` and a pool of about 10.
- **Migrations:** `MIGRATION_DATABASE_URL` pointing at the *direct* endpoint.
- **Local:** both URLs point at Docker on `127.0.0.1:5433`.
- **Tests:** a separate `hobbi_test` database in the **same** `hobbi-dev` container, created without touching anything else.
- The runtime avoids session-level features such as `LISTEN`, advisory locks and temporary tables, because transaction pooling cannot support them.

### D-007 Media storage. *Accepted*

- Use `@nestjs/storage` `S3Disk`. Its documentation covers R2 (`region: 'auto'`, a custom endpoint) and it has no AWS SDK dependency.
- Buckets are private. Uploads go through presigned URLs limited to one key, one content type and about a 10 min lifetime. Downloads use presigned GET URLs of about 15 min, issued only after a policy check.
- Media is **never** given a public URL. Approved public media is served through short-lived signed URLs. A CDN with signed cookies can come later.
- **Development and test:** proposed is a `minio` service added to the `hobbi-dev` compose project under the compose profile `storage`. It is opt-in and creates a new named volume, leaving the existing ones untouched. Unit tests use `InMemoryDisk`. **This needs your approval because it adds a container.**

### D-008 Real-time messaging. *Accepted*

- Use `@nestjs/websockets` with `@nestjs/platform-socket.io` and **a single instance** at first.
- The handshake is authorized in `server.use()` with the session cookie (web) or the access token (native). Rooms are joined **only by the server**.
- **Scaling later:** move to `@socket.io/redis-adapter` on Upstash Redis over TCP, or to the Postgres adapter on a *direct* Neon connection. Neither is a hard dependency now. See [WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md).

### D-009 Background work without Redis. *Accepted*

- **Scheduled work:** `@nestjs/schedule` runs sweeps for offer expiry, reminders, scheduled campaigns, story expiry, deletion grace and pending-booking expiry. Each sweep claims rows with `FOR UPDATE SKIP LOCKED` and is idempotent.
- **Side effects:** push and email go through an outbox, written in the same transaction as the business change. A worker delivers them with bounded retries and backoff. *As built in M6:* `@nestjs/outbox` with its own `outbox` schema instead of an `outbox_events` table (D-017).
- **Jobs so far** (all registered only when `JOBS_ENABLED=true`; times are the container's clock, UTC in the image):
  - `media-sweep`, hourly: stale uploads, the rejected-media purge, staging orphans (M2).
  - `account-deletion-sweep`, hourly: anonymization after the grace period (M1).
  - `series-horizon`, daily at 03:00: extends recurring series to 90 days (M4).
  - `activity-reminders`, every 5 minutes: 24-hour and 2-hour reminders (M6).
  - The outbox relay (not a cron job): polls every 2 seconds and delivers pushes (M6, D-017).
  - `bookings-sweep`, every 5 minutes: expires pending bookings and waitlist entries of started sessions, passes on lapsed offers, completes ended sessions, purges old idempotency records (M5).
- `@nestjs/locks`, with a Drizzle store, is added only when there is more than one instance.
- **Redis is not used in v1.** It becomes justified only for multi-instance Socket.IO or a distributed rate limiter.

### D-017 Transactional outbox: `@nestjs/outbox`. *Accepted (2026-12-24)*

D-009's outbox is built on the first-party `@nestjs/outbox` 1.0.1 (with `@nestjs/store-kit` 0.1.4) instead of a hand-written `outbox_events` table and worker. You approved this when M6 started; the API's AGENTS.md prefers first-party packages.

- **Store:** `PostgresOutboxStore` through `fromDrizzle(db)`, in the `outbox` schema (`messages`, `dead_letters`, `inbox`, `migrations`). `migrate: false`: the schema ships as Drizzle migration `0008_outbox`, written from `PostgresOutboxStore.migrationSql({ schema: 'outbox' })`.
  - **Upgrading the package** to a new `schemaVersion` needs a new migration (`migrationSql({ from })`). The store logs `OutboxSchemaError` at boot when the schema is behind.
  - **Startup:** a schema behind the package (a missed migration) stops the boot. An unreachable database does not: the API starts, reports 503 on readiness, and the store checks again on first use.
- **Verified:** the package's store and inbox contract suites (27 cases, concurrency included) pass against our schema and pool.
- **Connection pooling (D-006):** only transaction-scoped advisory locks (`pg_advisory_xact_lock`) are used, which transaction pooling allows. Push messages are unkeyed (`key: null`), so producers take no advisory lock inside booking transactions.
- **Relay:**
  - It polls when `JOBS_ENABLED` (every 2 s, leases of 60 s, 4 at a time).
  - Retries use exponential backoff with full jitter (10 s doubling to 30 min, 8 attempts). Permanent failures (`PermanentDeliveryError`, for example Expo answering 400) go to the dead letters at once.
  - Handlers use the inbox, so a redelivered message is skipped.
- **Payloads hold notification ids only.** Dead letters therefore never hold personal data.
- **OpenAPI export:** has no database, so it uses `OUTBOX_DRIVER=memory`. Production requires `postgres`.

### D-010 Idempotency. *Accepted*

- The first line of defence is natural keys: unique constraints on bookings, follows, memberships, reviews, and `messages.client_message_id`.
- The `Idempotency-Key` header is supported on `bookings.create`, `campaigns.send` and `media.initiateUpload`, using `@nestjs/idempotency` with a Drizzle store. If the spike finds the package unsuitable, a small `idempotency_keys` table does the same job.

### D-011 Monitoring. *Accepted*

- The scaffold's `ObserveModule` (NestJS Observe) stays as it is and **unlinked**. It sends nothing until `OBSERVE_APP_KEY` is set. We will **not** run `observe link`.
- Hosted environments get **Sentry** through `@sentry/nestjs`. It is enabled **only when `SENTRY_DSN` is set** and has a scrubber for personal data.
- **To avoid running two monitoring tools, choose one of these for hosted environments:**
  - (a) Sentry only, leaving Observe unlinked. This is **proposed**, because the brief specifies Sentry.
  - (b) Observe only.
- Logs are structured JSON from Nest's built-in `ConsoleLogger({ json: true })`, with a request ID and redaction. No new logging dependency.

### D-012 Shared packages are built to `dist`. *Accepted*

- The `@hobbi/*` packages compile to `dist/` (ESM plus `.d.ts`), with an `exports` map.
- The clients run TypeScript 5.x (web) and 6.0 (mobile). Shipping compiled JS avoids `transpilePackages` and Metro configuration changes in the scaffolds we are preserving.
- `@hobbi/config` provides the shared `tsconfig` base for packages only. The app `tsconfig` files are untouched.
- The `.d.ts` output is checked to compile under web's TypeScript 5 in Phase 4.

### D-013 HTTP platform. *Accepted*

- Keep `@nestjs/platform-express`, which is already installed and works with the Socket.IO adapter. `NodeAdapter` is faster, but switching brings no benefit for this workload.
- Versioning is URI-based (`enableVersioning`, default `1`) so paths start with `/v1`. Health endpoints are version-neutral.

### D-014 Deployment prerequisites (nothing is provisioned)

- **Railway:** runs the API from `apps/api/Dockerfile` with the build context at the repo root. Migrations run as a pre-deploy command.
- **Neon:** project, a `main` branch for production, a `staging` branch, and separate roles for runtime and migrations.
- **Other services:** R2 buckets per environment, Vercel for web, EAS for mobile, Cloudflare DNS, and an optional Sentry project.
- All of this needs your approval and real account access. See [DEPLOYMENT.md](DEPLOYMENT.md).

### D-015 Search and geo. *Accepted*

- Text search uses a PostgreSQL full-text `tsvector` generated column with a GIN index.
- Geo search uses `numeric` lat and lng, filtered by a bounding box with a btree index and then by Haversine distance in SQL.
- No PostGIS in v1. The local `postgres:17` image does not include it, and the volume of data does not need it yet.
- Recommendations are deterministic and rule-based: interests, followed clubs, proximity and recent popularity. There is **no ML or LLM**.

### D-016 New dependencies. Accepted

| Package | Purpose |
|---|---|
| `@nestjs/authentication` | sessions, tokens, password hashing |
| `@nestjs/authorization` | policies |
| `@nestjs/storage` | R2 / S3 storage |
| `@nestjs/throttler` | rate limits |
| `@nestjs/terminus` | health checks |
| `@nestjs/schedule` | sweeps |
| `@nestjs/event-emitter` | after-commit in-process events |
| `@nestjs/websockets`, `@nestjs/platform-socket.io` | realtime |
| `@nestjs/idempotency` | Idempotency-Key |
| `@nestjs/outbox` (with `@nestjs/store-kit`) | transactional outbox; added in M6 with your approval (D-017) |
| `@nestjs/mail` | email, once Q-10 is answered |
| `helmet` | security headers |
| `@sentry/nestjs` | optional, enabled only when `SENTRY_DSN` is set |
| `openapi-typescript` (dev) | generating types |
| `openapi-fetch` | runtime of the API client |
| `socket.io-client` (dev) | realtime tests |

Versions will be pinned through the lockfile. **The effective `minimumReleaseAge` value is unverified:** `pnpm config get minimumReleaseAge` returned `undefined` locally, while the workspace's exclude list implies a policy is active. F0(d) confirms the value before choosing versions. Several candidates were published only on 2026-12-22, among them `@nestjs/authentication`, `@nestjs/mail`, `@nestjs/locks`, `@nestjs/idempotency`, and `@nestjs/websockets` and `@nestjs/platform-socket.io` 12.7.6, so an older release may be needed. `@nestjs/websockets` and `@nestjs/platform-socket.io` must match the installed `@nestjs/common` and `@nestjs/core` at 12.7.6. No `allowBuilds` changes and no Prisma.

---

## F0 results (2026-12-23)

The trials ran as one throwaway Vitest file against an in-process Nest 12.7.6 app and real MinIO. The file was deleted afterwards.

| Trial | Result | Follow-up |
|---|---|---|
| (a) Zod → `@nestjs/swagger` 12.2 | ✅ `@Body({ schema })` and `@Query({ schema })` validate through `StandardSchemaValidationPipe`. The default error body is Nest's `{message[], error, statusCode}`, which F1 changes to problem+json. `.meta({ id })` produces named components. Enums, `nullable`, `date-time`, `additionalProperties: false`, examples, query coercion and defaults all appear correctly. Discriminated unions become `oneOf` with no `discriminator` mapping. `@ApiResponse({ standardSchema })` documents responses. | Default operationIds look like `ThingsController_create_v1`, so every route sets `operationId` explicitly; the completeness test enforces this. `z.uuid()` enforces RFC version bits, so seed IDs must be valid v4 UUIDs. UUID and date patterns appear verbosely in the spec, which is harmless. **D-001 confirmed.** |
| (b) `@nestjs/authentication` 1.1.0 | ✅ It is a library of services plus a global guard; it ships no fixed routes. Our own controllers serve `/v1/auth/*` and stay fully Swagger-documented. Behaviour verified: web sign-in sets `__Host-sid` (HttpOnly, Secure, SameSite=Lax, Path=/, 7-day maximum age). A cookie POST with `Sec-Fetch-Site: cross-site` from an untrusted origin gets 403, while `http://localhost:3000` passes as a trusted origin. Anonymous requests get 401 with `errorCode: missing_credentials`. Native sign-in returns `{accessToken, refreshToken, expiresIn}` and sets no cookie. Bearer auth works. Refresh rotates the token, and reusing an old refresh token returns 401 and revokes the family. Persistence uses the `SessionStore`, `RefreshTokenStore` and `EmailTokenStore` interfaces, which we implement on Drizzle and verify with the package's `authenticationStoreContract()`. Each credential provider needs its own `order`. | `CORS_ORIGINS` feeds `session.trustedOrigins` and `enableCsrfProtection({ trustedOrigins })`. Browsers accept Secure cookies from `http://localhost` (per the package documentation; I did not test in a real browser). `AUTH_COOKIE_SECURE=false` is the development fallback, which switches to the `sid` cookie. Password reset uses `PasswordResetHandler` (find user, send, update password); the emailed link is sent directly by the mail service and never written to the outbox, so reset tokens are never stored in plaintext. **D-002 confirmed.** |
| (c) `@nestjs/storage` S3Disk with MinIO | ✅ `signedUpload(key, { contentType, contentLength })` returns a PUT with fixed `content-type` and `content-length` headers. The upload succeeded, and a mismatched content type was refused (403). `stat()` reports the size and type. A ranged `get()` returned the PNG magic bytes. An anonymous GET on the private bucket returned 403, and a signed GET returned 200. | A client-side test that sends more bytes than the signed length hangs rather than failing, so size is re-checked with `stat()` on complete (BR-MED-2). **D-007 confirmed.** |
| (d) Dependency policy | ✅ `pnpm add` of packages published 2026-12-22 passed "Lockfile passes supply-chain policies", so the release-age policy admits them. Peer warnings come from existing dependencies (the Nest CLI's chokidar, and web's ESLint 10 against `eslint-plugin-*`), not from the new ones. | `@nestjs/drizzle` is not used (D-005). |

**Development storage (revised the same day):** the upstream `minio/minio` and `minio/mc` repositories can no longer be pulled from Docker Hub ("pull access denied"), and `quay.io` requires authentication. A fresh machine or CI could not have started the storage profile. Compose and CI therefore use Chainguard's maintained builds, `cgr.dev/chainguard/minio` (`RELEASE.2026-12-21`) and `cgr.dev/chainguard/minio-client`. Both pull publicly and support amd64 and arm64. The free tier publishes only `latest`, so both are pinned by digest; refresh the digests deliberately. These images contain no `curl`, `wget` or `grep`, and the client has no shell. The healthcheck is therefore a raw HTTP probe using bash builtins, and the buckets are created with an `MC_HOST_*` alias. The new volume is `object_storage_data`; the previous `minio_data` volume was left untouched and is now unused.

**M1 implementation notes (2026-12-23):**

- **The pending-deletion restriction is a global interceptor, not a guard.** Nest orders global guards by module registration order, and the first version, a guard, ran *before* authentication, so it never saw the user. The e2e test caught this. Interceptors always run after every guard and before validation, so the check sees the resolved user and is deny-by-default for every route added later.
- **Admin accounts cannot request their own deletion** (`AccountPolicy.requestDeletion`); admin accounts are managed internally (Q-15).
- **The date of birth cannot be changed** through `PATCH /v1/me`, because the 18+ check runs once, at sign-up. Avatars wait for media (M2).

**M2 implementation notes (2026-12-23):**

- **Upload purposes open with the milestone that owns them.** All purposes exist in the database enum, because enum values are append-only. `POST /v1/media/uploads` accepts only `avatar` today. `activity_cover`, `club_logo`, `club_cover` and `verification_document` open in M3; `post` and `story`, the only purposes that will accept video, open in M9. No purpose is accepted before its ownership checks exist.
- **Validation:** the server checks magic bytes, the exact stored size (re-checked with `stat`, because an oversized presigned PUT hangs instead of failing), image dimensions up to 8192 px, and video duration up to 60 s (the MP4 `moov/mvhd` box is found with ranged reads). Failed uploads have their object deleted. **EXIF and GPS metadata: stripped, except orientation (Q-23, decided 2026-12-24).** *Correction:* an earlier version of this note said stripping would need `sharp`. It does not. Removing metadata segments is lossless and pure JavaScript, built on the segment walker the inspector already has: the JPEG APP1 Exif and XMP segments, PNG `eXIf` and text chunks, and the WebP `EXIF` chunk. The catch is the Orientation tag: removing everything makes portrait phone photos display sideways. **This is a privacy decision for you (Q-23 below).** Approved avatars are served as the original bytes, so a phone photo's GPS location is currently downloadable by anyone who can see the avatar.
- **Appeal window:** rejected media is deleted 30 days after the decision unless appealed (`MEDIA_APPEAL_WINDOW_DAYS`). This is a default under Q-09 and Q-12.
- **Deferred:** `Idempotency-Key` on `media.initiateUpload` moves to M5, with the idempotency store. A duplicate initiation only creates an unused pending row, which the hourly sweep marks failed. Notifying the owner of moderation decisions arrives with notifications in M6.
- **Audit log:** in place. Every admin moderation write records its row in the same transaction.
- **Cursors** carry the database's exact timestamp text. A JS `Date` drops microseconds and repeated rows across pages; the e2e test caught this.

**M3 implementation notes (2026-12-24):**

- **Fix to committed M2 code: uploads now go to a staging key.** A presigned PUT cannot be revoked, so the old upload URL stayed writable for up to 10 minutes after `complete`. Re-sending the original bytes, GPS data included, would have replaced the validated object. Clients now upload to `uploads/…`. `complete` copies the object once to the final `media/…` key, which no URL can write, and inspects, strips and stores it there. Staging objects are deleted on completion and swept after 2 hours. An e2e test re-sends the original bytes after completion and checks the stored file is still clean; the test was confirmed to fail against the old behaviour.
- **Second fix to committed M2 code: one request validates each upload.** Parallel `complete` calls (a double tap, a retry after a timeout) raced: a second request could see the already-stripped, smaller file, call it a size mismatch, and fail and delete a valid upload. A test reproduced this (`[200, 422, 200]`). Now `complete` first claims the row (`awaiting_upload` → `uploaded`, a single guarded `UPDATE`), and only the winner copies, inspects and strips. Other callers get the current view (`uploaded` while it runs). Unexpected errors give the claim back, and rows stuck in `uploaded` for an hour are failed by the sweep.
- **Club media is authorized by club role, not by who uploaded it.** Seeing, completing, appealing and deleting a club's logo, cover or documents needs the role the purpose requires (`club.profile`, or the owner for documents), read fresh. A removed manager loses access to what they uploaded; the owner keeps it. Deleting media clears it from avatars and club logos and covers. A document of an open verification request cannot be deleted (409). Both fixes have tests that were confirmed to fail against the previous code.
- **Q-24 backstop:** the anonymization sweep never claims an account that owns a club, even one registered after the deletion request.
- **`ClubAccess.require(user, clubId, need)`** is the single authorization path for club-scoped work. It reads staff permissions fresh on every request, so removed managers lose access at once. It answers 404 for an unknown club, or a suspended club when the caller isn't its staff, and 403 for a missing role or permission. Routes use `@Can.Anyone()` and call it first, because policy arguments run before validation and would answer 403 where 404 is correct. Child resources take their club from their own row.
- **Club media:** `club_logo` and `club_cover` (needing `club.profile`, moderated, public once approved) and `verification_document` (owner only; PDF, JPEG or PNG; not publicly moderated; visible only to the owner, and to admins through the admin API). **PDF metadata is not stripped**, because those documents are never public. `activity_cover` opens in M4, with activities.
- **Invitations** email arbitrary addresses, so they are rate-limited per account (20 per hour by default).
- **The dev seed** sets one club `verified` directly. That is development data only; real clubs reach `verified` only through admin review.

**M4 implementation notes (2026-12-24):**

- **Publishing is one guarded `UPDATE`.** It checks all of BR-ACT-2 in its `WHERE`: club active and verified, subscription active, required fields, active category and location, not admin-locked, and a future scheduled session. When it changes nothing, one follow-up read names the first unmet condition (`CLUB_NOT_VERIFIED`, `SUBSCRIPTION_REQUIRED`, `ACTIVITY_INCOMPLETE`, `NO_UPCOMING_SESSION` or `ACTIVITY_LOCKED_BY_ADMIN`). So a concurrent change cannot slip between check and write.
- **Other writes are guarded the same way.**
  - Session edits require `scheduled`, a future start, `ends_at > starts_at` and `reserved_count <= capacity` in the statement itself.
  - Activity edits are conditional on the status the checks saw, so a concurrent publish turns a field-clearing edit into a 409, never a published activity without a location.
- **Visibility:** a draft or unpublished activity is 404 to everyone without `activities.manage`, including staff who have other permissions. A published one that they cannot manage gets 403 on writes. Sessions and series take their club from their activity.
- **Series:** each generated session records `series_slot`, the local date it was generated for, under a unique index on `(series_id, series_slot)`.
  - Generation is `INSERT … ON CONFLICT DO NOTHING`, so it is idempotent, and safe for concurrent runs and crashes.
  - Moved or cancelled occurrences are never re-created.
  - The daily job (03:00, `JOBS_ENABLED`) claims series with `FOR UPDATE SKIP LOCKED` and pages by id, so it always ends, even when some series stay due because they have no capacity.
- **Time zones:** `Intl` only (Node 24 has no `Temporal`), in `zoned-time.ts` with unit tests covering both DST directions in both hemispheres. Session instants are stored in UTC with the venue zone. The server checks the zone exists (`INVALID_TIMEZONE`).
- **Discovery SQL:** a `LATERAL` subquery picks each activity's first session matching the session filters (time window, free seats, and the point radius applied to that session's venue).
  - Text search turns the input into prefix terms of letters and digits only (`toPrefixQuery`), so tsquery syntax never reaches PostgreSQL; fuzzed in the e2e tests.
  - Geo uses a bounding box, then Haversine in SQL (D-015).
  - Cursors are exact: the timestamp text or the float distance, plus the id. They are bound to the filters.
  - Covers come from one batched query of approved images.
  - Clubs gained a generated `search_vector`.
- **Hand-offs:**
  - **M5:** booking checks for draft deletion, series edits and series ending (today `reserved_count = 0` is exact, because no bookings exist yet); cancelling a session cascades to its bookings (BR-ACT-8); participants of unpublished activities or cancelled sessions need to see their own bookings even though the public gets 404; popularity in recommendations.
  - **M6:** notifications for session time, location or cancellation changes (BR-ACT-7/8).
  - **M7:** followed clubs in recommendations.
  - **M13:** the admin unpublish sets `unpublished_by_admin`.
- **Dev seed:** a published weekly activity (Tue and Thu, 18:30 Budapest) for `budapest-climbing`. Its sessions are generated from the series rule relative to the day of seeding, never from fixed dates.

**M5 implementation notes (2026-12-24):**

- **One seat ledger.**
  - `SeatLedger` is the only code that changes `reserved_count`. It keeps `reserved = pending + approved + offered ≤ capacity` for every session.
  - A booking claims its seat with §8's single conditional `UPDATE`, which also checks that the club is not deleted.
  - Every release, offer, accept, join, capacity change, cancellation cascade, sweep and anonymization locks the session row first. Then come bookings, then waitlist entries.
  - Deadlocks and serialization failures are retried up to 3 times (`transactionWithRetry`).
  - Every e2e test in the booking suites ends with the reconciliation query.
- **The clock decides, not the sweep.**
  - Approving needs a session that has not started, and so does the explorer's cancel.
  - Accepting needs a live offer, and joining needs a future session.
  - Attendance checks its window.
  - The 5-minute sweep only brings statuses and counts up to date.
  - An offer found expired, or a session that can no longer be booked, is closed and its seat passed on in a committed transaction. The caller then gets the error.
- **History is kept.**
  - Bookings and entries reference their session with `ON DELETE RESTRICT`.
  - Series edits replace only sessions with no booking or waitlist rows at all. Ending a series cancels unbooked sessions.
  - Explorers can read their own bookings after an activity is unpublished or a session cancelled.
- **Your own waitlist entry when booking directly:** a `waiting` entry is closed as `left`. An open offer must be accepted instead (409 `WAITLIST_OFFER_PENDING`), so nobody holds two seats.
- **Phones (BR-BKG-9):**
  - Only staff with `bookings.manage` see them, only on approved bookings, and only until `PHONE_DISCLOSURE_DAYS` (7) after the session ends.
  - The explorer's own view never includes the explorer block.
  - Calendar files carry no contact data.
- **Tickets and calendar files:**
  - A ticket is 128 random bits, base32 (26 characters).
  - The calendar file follows RFC 5545: UTC times, escaped text (a title cannot inject properties), CRLF line endings, lines folded at 75 octets, and a stable UID.
- **Idempotency (D-010):** `@nestjs/idempotency` 1.0.1 with a PostgreSQL store.
  - The store passes the package's contract suite, including its 16-caller concurrency cases.
  - Keys are hashed with SHA-256 for the primary key, because long keys exceed btree limits.
  - Responses are stored as JSON text, which round-trips exactly.
  - Scope is the signed-in user.
  - `ProblemException` now carries the whole problem as its response body, tagged with `errorCode`. So a replayed error renders exactly like the original, `code` included.
- **Explorer anonymization** cancels future bookings (`cancelled_by = system`) and closes open entries, passing seats on. Past bookings stay, showing "Deleted user".
- **Moved to M6:** `attendance.sendAnnouncement` (notification-only), and the notifications of BR-BKG-11.
- **Closing M4's hand-off on draft deletion:** no booking check is needed. A seat can only be claimed on a `published` activity, and an activity never returns to `draft` (unpublishing makes it `unpublished`). The `restrict` foreign key from bookings to sessions is the backstop.
- **A race found in review:** an explorer `waiting` next to free seats could book directly while staff offered them a seat. The offer check ran before the seat claim, so they could end up holding a pending booking and an offer. The check now runs again under the session lock the claim holds. A deterministic test, in which another connection holds the session lock while the offer lands, fails against the previous code (201) and passes now (409 `WAITLIST_OFFER_PENDING`).

**M6 implementation notes (2026-12-24):**

- **Producers write in the business transaction.**
  - `NotificationsService.toUsers`, `toClubStaff`, `toClubOwner` and `toSessionBookers` each insert the in-app notifications with one `INSERT … SELECT`, leaving the actor out (BR-NTF-5).
  - They queue push work as outbox messages of up to 500 notification ids.
  - A rolled-back change therefore leaves neither a notification nor a push (tested).
- **Choke points:**
  - Every waitlist offer, automatic or manual, notifies in the seat ledger.
  - A session cancellation sends one `session.cancelled` per affected person (bookers and waiting people), not one `booking.cancelled` per booking.
  - `session.changed` is sent only when the start time or the place changes, and only to pending and approved bookings.
- **Produced now:**
  - Bookings: `booking.requested`, `.approved`, `.rejected` and `.cancelled`.
  - Waitlists: `waitlist.offered`.
  - Reminders: `activity.reminder`.
  - Sessions: `session.changed` and `session.cancelled`.
  - Announcements: `announcement`.
  - Decisions: `verification.decided` (deferred from M3) and `moderation.decided` (deferred from M2).
  - The other types are in the enum for later milestones: memberships in M9, messages in M8, campaigns in M11, reviews in M10, and `waitlist.offer_expiring` per Q-31.
  - Expired pending bookings send nothing, because BR-NTF-2 has no such type.
- **Push delivery is built when sent.**
  - The handler loads the notification, the recipient's status and their enabled devices at delivery.
  - It skips recipients that are deleted or suspended, notifications that were dismissed or read, and reminders whose session is no longer scheduled.
  - **Each Expo request is its own unit.** Requests hold at most 100 messages and are cut only at notification boundaries, using each recipient's 10 most recently registered devices. Once Expo accepts a request, its notifications get `pushed_at`, so a retry after a 429 or 5xx on a later request sends only the rest. This was found in review and fixed; the test fails against the earlier code.
  - 429, 5xx and network failures are retried; other 4xx answers go to the dead letters. A ticket saying `DeviceNotRegistered` disables that device (BR-NTF-4), and registering it again re-enables it.
  - **Known limitations:**
    - Expo push *receipts* (fetched minutes later) are not polled yet, so a `DeviceNotRegistered` that only appears there is not seen.
    - A crash between Expo accepting a request and the `pushed_at` write can repeat that request's pushes once.
- **Reminders:**
  - Sent 24 h and 2 h before the start, for approved bookings of scheduled sessions. Each is sent exactly once, through a `notification_keys` row inserted with `ON CONFLICT` in the notification's own transaction; tested with three concurrent sweeps.
  - A reminder whose moment had already passed when the booking was approved is skipped, because the approval itself was the news.
  - The 24 h reminder is never sent inside the last 2 hours.
  - The key includes the start time, so a session that moves gets its reminders again for the new time.
- **Announcements:** up to 500 characters, sent in the notification itself (there is no read endpoint). Allowed until 7 days after the session ends, never for a cancelled session, and limited per account per hour (`ANNOUNCEMENT_RATE_LIMIT_PER_HOUR`).
- **Privacy:**
  - Texts are short (an activity, club or category label) and never contain phone numbers or email addresses.
  - Expo tokens are never returned by the API and are masked in logs.
  - Anonymization deletes the user's notifications and devices after their bookings are released, so clubs and the next person in line still hear about it.
- **Housekeeping**, after each reminder sweep:
  - Outbox inbox records older than 7 days are pruned. Retries span under an hour.
  - Reminder keys older than 30 days are deleted.
- **Pending deletion:** `DELETE /v1/push-devices/{id}` is allowed in the restricted session (BR-ACC-8), so signing out stops pushes. Pushes still go to accounts awaiting deletion while they keep a registered device.
- **Club media decisions** go to the staff holding the permission that governs the media: `club.profile` for the logo and cover, `activities.manage` for activity covers.
- **Retention:** notifications are kept until dismissed. A retention period waits for Q-09.
- **Still to come:** realtime `notification.created` and the unread-count events arrive with the Socket.IO gateway in M8.

**M7 implementation notes (2026-12-24):**

- **One visibility rule for people.** `visiblePerson(user, viewer)`: the person is an explorer with status `active`, and neither has blocked the other. It applies to every person-returning route:
  - profiles, follow targets, the follower, following and mutual-connection lists, friends, search, and club follower lists;
  - every person *inside* those lists, and the counts, so counts always match what the viewer can see.

  A blocked pair therefore sees 404 and absence everywhere, the same as for an account that does not exist (BR-SAF-1). Accounts awaiting deletion are hidden from the social graph during the grace period and reappear if they cancel.
- **Public profile fields** (Q-13): display name, username, bio, approved avatar, follower and following counts, and the relationship to the caller. City, location, date of birth, phone and email are never shown.
  - People search matches display-name and username words (a generated `search_vector`, with username separators split), never email, phone or city.
  - "Explorers only" in RBAC means the results contain explorers only; any signed-in account may search.
- **Avatars between a blocked pair** are hidden in both directions for signed-in viewers, through the media access rule. Approved avatars stay fetchable anonymously, which is public by design for approved avatars.
- **Blocks:**
  - Any existing non-admin account can be blocked, explorer or club account. A block works whatever the other side did, and answers the same either way.
  - Follows end in both directions, and unblocking does not restore them.
  - Clubs themselves cannot be blocked (Q-13). Blocks do not affect bookings (BR-BKG-5).
  - Follow and block on one pair are serialized with a transaction-scoped advisory lock on the unordered pair (allowed under D-006). A 20-round race test fails without the lock.
- **Reports:**
  - The target must exist and be visible to the reporter, blocks aside: a victim blocks, then reports, and a blocked user's avatar stays reportable.
  - Users, clubs, activities and media are outside any club community, so their reports go straight to the admins as `escalated`, with no `club_id`. A club never sees reports about itself (BR-SAF-4).
  - Posts, comments, stories and reviews return 404 until their milestones. Messages became reportable in M8.
  - One open report per reporter and target (`ALREADY_REPORTED`), limited per account per hour (`REPORT_RATE_LIMIT_PER_HOUR`).
  - **Reports have no consumer until M13** (the admin queue).
- **Club follows:**
  - Following is idempotent and keeps an existing mute.
  - Muting needs an existing follow (`NOT_FOLLOWING`).
  - In M7, muting only removes the club from the "followed clubs" recommendation tie-break; its effects on campaigns and the feed arrive in M11 and M9.
- **Recommendations** (BR-DSC-5): followed, unmuted clubs rank after matching interests and before nearness. Without follows the order is unchanged, so the M4 ranking tests still hold.
- **Anonymization** deletes follows (both directions), club follows and blocks (both directions). Reports filed by or about the user are kept. Memberships are deleted when they arrive (M9).
- **Rule for later milestones:** every new surface that shows a person must filter with `visiblePerson`, or fetch avatars through the viewer-aware media path. This covers conversations and messages (M8), posts, comments, stories and members (M9), and reviews (M10). `MediaService.publicImages` does not know who is asking, so it is only safe on lists already filtered.
- **Accepted:** an avatar download link issued before a block stays valid for its signed lifetime (about 15 minutes).

**M8 implementation notes (2026-12-24):**

- **Dependencies:** `@nestjs/websockets` and `@nestjs/platform-socket.io` 12.7.6 (matching the installed Nest core) and `socket.io-client` 4.8.4 for tests, all approved in D-016. `socket.io` 4.8.4 is also a direct dependency, for its types only; it is the same copy `@nestjs/platform-socket.io` installs, so no new code enters the tree.
- **The gateway** (`/realtime`):
  - **Handshake:** namespace middleware authenticates through `WsAuthenticator` with the same credential providers as HTTP. It refuses accounts that are not `active` (suspended, and awaiting deletion: the pending-deletion interceptor guards HTTP only), and any browser `Origin` outside `CORS_ORIGINS`.
  - **Server options:** a small `IoAdapter` subclass (`RealtimeIoAdapter`, installed in `configureApp`) sets them from configuration.
  - **Client events:** one per-socket middleware handles them (see WEBSOCKET_EVENTS.md), so no HTTP guard, pipe or filter ever runs on a socket.
- **Revocation** re-checks a user's sockets against their live web sessions, native sessions and account status. It is called from logout, session revocation, revoke-others, password change and reset, and the deletion request (which drops every socket, since the account is no longer `active`). `RealtimeService.disconnectUser(id, 'suspended')` is ready for M13's suspension.
- **Club inbox rooms** are recomputed when a manager is removed or leaves, their permissions change, or they accept an invitation. Losing `messaging` evicts at once, as removal does (BR-CLB-4).
- **Conversations:**
  - One per pair (`direct_key`), opened with `ON CONFLICT DO NOTHING`, so concurrent opens agree.
  - Person-to-person conversations are explorer↔explorer only (BR-MSG-1). The mutual-follow question in Q-13 stays at its default: not required.
  - A conversation appears in inboxes once it has a message.
  - `POST /v1/conversations` answers 200 whether the conversation is new or existing, because opening is idempotent.
- **Blocks:**
  - Opening a conversation with a blocked person answers 404, as everywhere in M7.
  - An existing thread becomes read-only (`canSend: false`, sending answers 403 `CANNOT_MESSAGE`). Its history stays readable and the other person shows as `person: null`.
  - **This is BR-MSG-3's one exception to the M7 rule that a blocked person looks absent:** the thread stays, the person does not.
  - Opening and sending between two people take the same pair lock as block and follow.
  - Blocks never touch a club inbox (Q-34).
- **Clubs:** a message sent as a club stores the staff member in `sender_user_id`, for the club's own records, and the API never returns it. Read state and mute belong to the club (BR-MSG-2). Clubs start conversations under Q-35.
- **Idempotency:** the same sender and `clientMessageId` with the same text, in the same conversation and on the same side, returns the first message with 201. Anything else with that id answers 422 `CLIENT_MESSAGE_ID_REUSED`. Concurrent retries resolve on the unique index.
- **Read state:** the position is a message, compared by `(created_at, id)`, and only moves forwards. `last_read_at` records when it was set. `markConversationRead` requires a JSON body (`{}` reads everything).
- **Notifications:**
  - `message.received` follows Q-36. Recipients are the other person, or the club's owner and managers holding `messaging`. Muted conversations get none (BR-MSG-7).
  - `NotificationsService.toEach` lets each recipient get its own ids (broadcast copies live in different conversations).
  - `notification.created` reaches sockets through a second outbox consumer of the push topic.
- **Broadcasts** (BR-MSG-6) go to explorers who are `active` and hold an approved booking:
  - of one session; or
  - of every session of the activity that is not cancelled and ended less than 7 days ago (the announcement window, BR-ATT-3).

  The missing conversations, participants and messages are written in one transaction with set-based inserts. Broadcasts accept `Idempotency-Key` and are limited per account per hour (`BROADCAST_RATE_LIMIT_PER_HOUR`). Sent messages are limited per account per minute (`MESSAGE_RATE_LIMIT_PER_MINUTE`, API_STANDARDS §12).
- **Message reports** (BR-SAF-2): anyone who can read the conversation can report a message, including after a block (the history stays readable). Reporting your own side's message gets 422 `CANNOT_REPORT_SELF`, and anyone else gets 404. A message is private, not community content, so its report goes to the admins (`escalated`, no `club_id`), and a club never sees reports about its own messages (BR-SAF-4).
- **A suspended club** keeps reading its inbox, but cannot send, start conversations or broadcast (403 `CANNOT_MESSAGE`). Explorers cannot write to it either: the club is hidden from everyone but its staff.
- **Realtime calls after a commit** (revalidating sockets, syncing club rooms) log their failures rather than throw, so a sign-out or a staff change that succeeded never answers 500.
- **Anonymization** keeps messages and participant rows (Q-09). The deleted person shows as `person: null` and the thread becomes read-only; their message notifications go with their other notifications.
- **Block checks at emit time:** for read indicators, a test covers it and fails without the check. For `message.created`, the check needs a block to commit between a send's commit and its delivery, which a test cannot time reliably, so it is untested. Sends racing a block are tested; they never fail with a 5xx.
- **Found while testing:** negating `visiblePerson(…)` in SQL applied `NOT` to its first clause only, so the read-indicator block check never fired. The fragment is now parenthesized at its source, which also protects M7's callers.
- **Known limit:** a web socket is cut when its session is revoked, not when the session idles out or reaches its absolute expiry. It keeps receiving events until it disconnects. Native sockets end with their access token.

**M13 implementation notes (2026-12-24, built before M9 to M12 at your request):**

- **Scope:** 17 of the 18 remaining admin operations; `admin.listCampaigns` followed in M11. It waited for campaigns (M11): there is nothing to list, and an empty endpoint would be a placeholder. The dashboard and statistics count only what exists, so posts, reviews and campaigns join with M9 to M11. Posts, comments, stories and reviews cannot be reported yet, so they cannot be removed either.
- **Audit (BR-ADM-2):** every write records its audit entry in its own transaction, with the request id. A removal refused after its first writes rolls all of them back, audit and notifications included (tested). Two reads are audit-logged as well: the full user record (`admin.user.viewed`, RBAC) and a reported message (`admin.report.message_viewed`, private content).
- **Suspension:**
  - **A user:** the status and audit change in one transaction. After commit, every web session and native token family is revoked, and live connections close with `session.revoked` (`suspended`). The person is emailed (Q-37).
  - **Effects:** the profile is hidden by the person-visibility rule; the avatar and other personal media by a new owner check in media access and in `publicImages`; conversations become read-only; bookings are kept (Q-39).
  - **Admins cannot be suspended** (BR-ADM-5): 403 `CANNOT_SUSPEND_ADMIN`.
  - **An account awaiting deletion can be suspended.** Its deletion is not processed while it is suspended, and a restore returns it to `pending_deletion`. If its grace period has passed by then, the next sweep anonymizes it.
  - **Needs legal review (Q-08, Q-09):** a suspended person cannot sign in, so they cannot request deletion, and a deletion they already requested pauses while they are suspended. Whether that is acceptable for erasure requests is not something this build can settle.
  - **A club:** discovery, booking, publishing, broadcasts and conversations already check the club's status (M3 to M8); M13 adds hiding its logo and cover. Every staff member is notified.
  - **Suspending the person who owns a club does not suspend the club.**
- **Unpublishing** sets `unpublished_by_admin`, so the club gets 422 `ACTIVITY_LOCKED_BY_ADMIN` when it tries to publish again. Bookings are kept (BR-ACT-3). No endpoint in the inventory lifts the lock; it stays a support action.
- **Reports:** the queue is `open` and `escalated`, oldest first. A dismissal closes one report and frees the reporter's open-report slot (closing the M7 hand-off). A removal follows Q-38. An author or target that is already suspended counts as done (`alreadySuspended` in the audit metadata), so a repeat offender's content can still be removed. Dismissing or removing does not log a view of a reported message; only opening the report does.
- **Statistics** use one grouped scan per table, joined to the series of days.
- **Post-commit work** (revocations, email, object deletion, socket events) runs step by step after the transaction. Failures are logged and never turn a completed action into an error.

**M9 implementation notes (2026-12-24):**

- **One visibility rule per kind of content.** `visiblePost`, `visibleComment` and `visibleStory` (`apps/api/src/modules/community/visibility.ts`) are parenthesized SQL conditions, as `visiblePerson` is.
  - **Where they apply:** every post, comment and story the API returns, counts or serves media for: get, the person and club lists, the feed, comments, likes, reports and media access.
  - **Clauses:**
    - status (`hidden` for the author and moderators, Q-44; `removed` for no one);
    - an active author (or an active club, for content made as a club);
    - an active community club (staff aside);
    - no block either way with a person (Q-34: never for club content);
    - visibility (`public`; `followers` of the person or club; `members` and staff of the community).
  - **Moderators** of a community see everything in it that is not removed, blocks and visibility aside (Q-45).
  - **Testing:** a table-driven matrix (9 viewers, including a moderator the author blocked, × 4 kinds of post) checks the post, both lists, the comments and the media for each. Removing any one of 11 clauses fails the suite: the post block clause and its club exception (Q-34), followers, members, hidden status, author active, the moderator override, the comment block clause, the story follow clause, the story approved-media clause (through reporting a story still in moderation), and media access through content.
- **Posting:**
  - Explorers post as themselves; club accounts post as a club (`actingClubId`, `community.moderate`), which puts the post in that club's community.
  - Posting inside a community needs an active membership or a staff role.
  - Media must be the author's own `post` uploads (or the club's), unused, and not failed, rejected or deleted (BR-COM-3).
- **Likes** are for explorers. Comments are by explorers, or by club accounts as a club.
- **Media:**
  - `post` and `story` uploads are open, and are the only purposes that take video. With a `clubId` they need `community.moderate`.
  - Their media is never public by itself: it is shown only while a post or story using it is visible to the viewer, so it returns 404 once a story expires.
  - **Two requests racing for the same media:** the unique indexes decide, and the loser gets 422 (tested), never 500.
  - **Video metadata (Q-23 for video):** QuickTime and MP4 `udta` and `meta` boxes (at the top level, and under `moov`, `trak` and `mdia`) and top-level XMP `uuid` boxes become `free` boxes of the same size with zeroed contents. Chunk offsets stay valid even with `moov` before `mdat`. A file that cannot be walked is rejected. Pure TypeScript, no ffmpeg. The whole video (at most 100 MB) is read into memory once, at completion, and rewritten only when metadata was found, so concurrent completions add up in memory. **Scope:** only metadata boxes are neutralized. Location carried in a timed-metadata *track* inside the media data (some action cameras and drones) is not removed; that would need a track-level rewrite.
- **Deleting** a post or story deletes it for good, with its media and their files, even when reported (Q-47). Admin removal (Q-38) marks posts, comments and stories `removed` and keeps them for review; the story purge leaves removed stories alone.
- **Memberships:** the members list pages over every row and then filters what a member may see, so paging never repeats or skips (tested). Removed members rejoin through approval (Q-46).
- **Feed and mute** follow Q-48.
- **Query cost (v1):** `commentCount` re-runs the post and comment rules for every comment of every post on a page, and the feed walks posts newest first through the visibility rule. Fine at v1 sizes; denormalized counts or a feed table would come later.
- **Pins:** at most 3 per community, serialized with a per-club advisory lock. Pinned posts come first on the first page of the club's list; later pages hold only unpinned posts.
- **Reports:** Q-40 routing; the admin dashboard counts the same queue as the admin list. Club moderators resolve with `hide` (the content is hidden, and every open community report about it is actioned) or `dismiss`, or escalate. Every decision is audit-logged.
- **Anonymization** (Q-41) deletes personal posts, comments, likes, stories and memberships, and keeps club content (closing the M7 membership hand-off).

**M10 implementation notes (2026-12-24):**

- **Eligibility (BR-REV-1)** is one query on the booking, locked for the transaction:
  - the reviewer's own booking (else 404);
  - status `approved`;
  - the session has ended and was not cancelled;
  - no attendance record of `absent` (`present`, `excused` and no record are allowed);
  - the club is active (Q-51).

  A double submit meets `unique(booking_id)` and gets 409 `REVIEW_EXISTS` (tested with two concurrent requests).
- **Replies:**
  - One per review, created or replaced with `PUT`, by staff with `community.moderate` of the reviewed club, whatever the blocks (Q-34 and Q-45 logic).
  - The staff member is kept for the club's records and never returned.
  - The reviewer gets `review.replied` on the first reply only, and never once anonymized.
- **The summary (BR-REV-3)** counts active reviews whose authors are not suspended: the average to one decimal (null without reviews), the count, and the distribution by stars.
- **Removal** by admins (Q-38) sets `removed`. The review leaves the list and the summary, and its author gets `content.removed`.
- **Admin dashboard and statistics** count active reviews and reviews posted per day. Only campaigns (M11) are still missing.
- **Anonymization** keeps reviews and replies (roadmap); nothing more is deleted.
- **Mutation checks:** removing any of the 5 eligibility clauses (own booking, approved, ended, not absent, active club), the 2 summary filters, the block filter in the list or its moderator exception, the first-reply-only rule, or the skip for anonymized authors fails a test.
- **Not built:** a notification when a club receives a review (no BR-NTF-2 type); clubs find new reviews by listing them.

**M11 implementation notes (2026-12-24):**

- **Billing (Q-07):**
  - Creating and sending need `campaigns.manage`, an active club (BR-CLB-9) and a subscription with status `active` (`SUBSCRIPTION_REQUIRED`, as for publishing).
  - **No pricing, quota, tier or per-message cost was added.** Anything like that is a decision for you.
  - The campaign history stays readable when the club is suspended or unpaid.
- **Audiences (BR-CMP-2):** one SQL rule per audience, always active explorer accounts (Q-55):
  - `followers`: the only audience for promotions, and muted followers are left out of them (Q-54, Q-56);
  - `members`: active memberships;
  - `past_participants`: approved bookings of sessions that started in the last 12 months;
  - `session_participants`: approved bookings of one session.

  Blocks do not apply, because a campaign comes from the club (Q-34). A table-driven test checks each audience and type, and removing any audience clause, or either check repeated at delivery, fails it.
- **Sending (BR-CMP-3):**
  - `send` answers 202 for both now and later, and accepts `Idempotency-Key`.
  - **Now:** the campaign becomes `sending` and an outbox message (`campaign.dispatch`, the campaign id only) is written in the same transaction.
  - **Later:** a sweep every minute (with `JOBS_ENABLED`) claims due campaigns with `FOR UPDATE SKIP LOCKED` and queues the same message. Cancelling locks the row too, so cancel and the sweep never both win (tested).
- **The fan-out** handles **one batch per outbox message**: `CAMPAIGN_FANOUT_BATCH`, default 1000.
  - Each batch inserts deliveries for people not yet reached (the `campaign_deliveries` primary key) and notifies exactly those people with the `campaign` type (push and in-app).
  - While people remain, it queues the next message, all in one transaction. The outbox inbox records the message in that same transaction, so each message runs exactly once and every handler call stays short.
  - Redelivered messages, direct re-dispatches and repeated sweeps notify nobody twice. Tested with a batch size of 2 and 5 recipients.
  - The club, its subscription and the session are checked again before every batch (Q-57).
- **Known limit:** if a batch keeps failing until the outbox gives up (a dead letter), the campaign stays `sending`. The dashboard counts `campaignsSending`, and `admin.listCampaigns` filters by status to find such campaigns.
- **Realtime counts** are pushed only to people with an open connection, so a campaign to many people does not run two count queries for each of them.
- **`notification_id`** on a delivery clears itself when the notification is dismissed or deleted (`ON DELETE SET NULL`), so dismissing a campaign notification and anonymizing a recipient keep working (tested).
- **Admin:** `admin.listCampaigns` (the M13 hand-off), with dashboard counts of campaigns sent in the last 30 days and campaigns still sending.

**M12 implementation notes (2026-12-24):**

- **Access (Q-07):** `analytics.view` for analytics and `exports.download` for exports, each with an active subscription (`SUBSCRIPTION_REQUIRED`). **No quotas, rate limits or pricing were added.**
- **Analytics** follow Q-58. A seeded fixture checks every figure exactly: bookings in every status and by every actor, past sessions, a cancelled session, attendance, a review, follows on two days, a member. Removing a status filter (approved participants, approved seats, muted) or including excused in the rate fails the test.
- **Exports** follow Q-59:
  - **CSV writer:** `apps/api/src/common/csv/csv.ts`, with its own unit tests for every formula character and quoting case. A round trip through a CSV parser checks names that start with `=HYPERLINK(…)`, `+`, `-`, `@`, or contain tabs, commas, quotes and line breaks.
  - **Phone rule:** reuses `BookingViews.phoneVisible`, the same function the booking screens use.
  - **Mutation checks:** removing the `bookings.manage` gate, the disclosure window, approved-only, the audit write, or the follower visibility rule fails a test.

**Phase 4 notes (2026-12-24):**

- **Contract check:**
  - Every response of the e2e run is checked against the committed `openapi.json`: the status must be documented, a JSON body must match the documented schema, and the content type must match. The check converts the OpenAPI 3.0 schemas with Zod's `fromJSONSchema`, so no new dependency was added, and it is independent of the Zod schemas the API uses.
  - `scripts/contract-coverage.mjs` then requires every operation to have answered with a documented 2xx at least once.
  - **It found and fixed:**
    - an undocumented 404 on the analytics routes;
    - an undocumented 403 on public routes for accounts awaiting deletion;
    - a `User-Agent` header documented as a *required* parameter on register and login (the typed client demanded it, and browsers cannot set it). It is now read by a custom decorator.
- **Authorization sweep:** generated from `openapi.json`, with every operation listed in an explicit table. It runs with real fixtures and the documented example bodies:
  - anonymous callers get exactly 401;
  - an unrelated explorer, another club's owner and a manager without permissions get 403 or 404 where the table says;
  - an account awaiting deletion gets exactly 403 outside its allowlist.

  Removing a staff check or the restricted session fails it.
- **Not installed:** Sentry (D-011 planned it as optional). There is no SDK and no `SENTRY_DSN` setting yet; adding `@nestjs/sentry` or `@sentry/nestjs` needs your approval.

## Open items after Phase 4

**For legal review (not settled by this build):**

- **Q-05:** whether self-declared age (18+) is acceptable in your markets.
- **Q-08 / Q-09 (retention and erasure):**
  - **Retention periods:** placeholders only.
  - **Suspension:** a suspended person cannot request deletion, and a requested deletion pauses while they are suspended (M13).
  - **Reported content:** authors may delete content with open reports (Q-47), and removed messages are kept for review (Q-38).
- **Q-16:** whether promotions need explicit opt-in consent beyond following (ePrivacy, GDPR).
- **Q-17:** the phone disclosure window (default 7 days after the session).

**Product decisions still open:**

- **Q-02:** an SLA for pending requests.
- **Q-03:** offer TTLs.
- **Q-04:** an explorer cancellation cutoff.
- **Q-06:** markets, locale and currency.
- **Q-07:** billing provider, pricing, trial and grace, and what lapsing does to published activities.
- **Q-10:** email provider, and whether email must be verified before booking.
- **Q-12:** media limits and the appeal window.
- **Q-13:**
  - private profiles;
  - mutual follow for messaging;
  - blocking clubs;
  - what membership unlocks.
- **Q-14:** editing and deleting reviews (needs new operations).
- **Q-15:** admin sub-roles.
- **Q-16:** campaign frequency caps.
- **Q-18:** delegating `staff.manage`.
- **Q-21:** the category list.
- **Q-22:** changing email.

**Sequencing changes from the roadmap:** the audit log, outbox and idempotency store each land with their first real consumer (M2, M5 and M6) instead of as empty F4 skeletons.

## Part C: Frontend decisions (approved 2026-12-24)

You approved every recommendation in [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md) §11 on 2026-12-24. The details and rationale are in that document; this part is the record.

| ID | Decision |
|---|---|
| FD-01 | Frontend work happens on `feat/frontend-foundation`, branched from `feat/backend-foundation`. Commits are made per verified slice; nothing is pushed. |
| FD-02 | Web reads authenticated data in the browser with `credentials: 'include'` against the API host. Server rendering is for public, anonymous data only. The same-origin rewrite stays deferred. |
| FD-03 | The admin console is web only. An admin who signs in on the native app sees "Use the web console". |
| FD-04 | One web origin serves the public pages, the app and `/admin` by path. The API has its own host. One `CORS_ORIGINS` entry per environment. |
| FD-05 | Approved token extensions: dark palette, spacing, type weights and line heights, motion, status styles, 4 new category pairs, glass materials and z-index. **This lifts ARCHITECTURE.md §3's "`@hobbi/design-tokens` must not be changed in this phase"** for the frontend phase. |
| FD-06 | New data-only package `@hobbi/i18n` for the domain vocabulary shared by web and native. |
| FD-07 | Arabic uses Western digits (`ar-u-nu-latn`) until Q-06 settles markets. Money is shown in the activity's own currency. |
| FD-08 | **Partly open.** App name "Hobbi", slug `hobbi`, scheme `hobbi`, brand icons. The iOS bundle id and Android package are **left unset** until you choose an org id, so native development builds (RTL reload, iOS 26 glass on a device, push) are blocked until then. |
| FD-09 | The dependency list in FRONTEND_ARCHITECTURE §10 is approved. Each package is installed in the phase that first uses it, at a version that passes the workspace release-age policy. |
| FD-10 | ~~Both apps offer an in-app "Reduce transparency" switch in addition to OS detection.~~ **Superseded by FD-15** (2026-12-28): there is nothing translucent left to reduce. |
| FD-11 | Tickets show the code as text and as a QR code. Check-in starts with manual code entry; camera scanning comes later. |
| FD-12 | The ux-laws "yellow Pro highlight" rule is dropped. "Attended" comes from attendance data. Yellow means "waiting on a decision". |
| FD-13 | **G-07 is approved as an additive API change** (the explorer's relation on `ClubView` plus a public `membershipMode`). It will be built as its own backend slice before E06 in Phase 4. G-01 and G-04 keep the interim UX. |
| FD-14 | **Declined:** `hobbi-handoff/spec.md` and `decisions.md` are not used. Requirements come from this repo's docs and `openapi.json`. |
| FD-15 | **No Liquid Glass (2026-12-28).** Neither app uses glass, translucency or backdrop blur on any page; surfaces are solid. The visual design comes from Google Stitch (the explorer project's design system, reused for web). Web: the `glass*` utilities became `surface` / `surface-raised`; dialog, sheet and toast backdrops no longer blur. Native: the `Glass` component, `expo-glass-effect` and `expo-blur` are removed; stack headers are opaque; the tabs use Expo Router's JavaScript `Tabs` on a solid bar instead of `NativeTabs`, which iOS 26 always draws as glass. The "Reduce transparency" switch is gone (supersedes FD-10) and [LIQUID_GLASS_CAPABILITY_MATRIX.md](LIQUID_GLASS_CAPABILITY_MATRIX.md) is historical. **Limit:** on iOS 26+ the system still draws some of its own controls (back button capsule, alerts, context menus) in glass. An Apple developer-forum answer and secondary write-ups (not checked against Apple's documentation) say `UIDesignRequiresCompatibility` is ignored by apps built with the iOS 27 SDK, so it was not added. Design source: Stitch projects *Hobbi — Mobile Explorer Enhancements* (mobile) and *Hobbi — Web (Stitch redesign)* (web). **Design source superseded by FD-16** (2026-12-30); the no-glass rule stays. |
| FD-16 | **Design direction from the Hobbi prototype (2026-12-30).** The design source is the interactive prototype "Hobbi prototype" (a private claude.ai Design artifact), replacing Stitch (FD-15, whose no-glass rule stays). Tokens: cool green-grey neutrals (light ground `#F4F5F3`, ink `#121816`; dark ground `#121615`), teal `#00695F` as the only accent, yellow only for waiting states, a new blue tone (`blueInk`/`blueSoft`) for waitlist and scheduled states (`statusTone`: `waiting`, `offered`, `scheduled` → `info`), a blue focus ring, 10 px controls and 14 px cards, 8 px badges, ink-filled chosen chips. Titles (web h1/h2, native text of size xl and above) use Schibsted Grotesk, which has no Arabic letters, so Arabic titles keep Noto Sans Arabic; body text stays Inter. Native adds `@expo-google-fonts/schibsted-grotesk` (two weights, Expo Go compatible). Every pair is contrast-tested in `packages/design-tokens`. Screens move to the prototype's layouts journey by journey. The logo keeps its supplied colours. |
| FD-17 | **Short ticket codes (2026-12-30).** New tickets get 8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (31 characters, no I, L, O, 0 or 1; about 40 bits from `crypto.randomInt`), so people can read them aloud. Codes are unique per session (`bookings_session_ticket_uq` on `session_id, ticket_code`, migration 0016), replacing the global unique constraint; approval skips codes already issued for the session. Check-in accepts the code with or without a hyphen or space in the middle, in any case, and still accepts the 26-character codes issued before this change. **Why this is acceptable:** a code is only checked in through `POST /v1/sessions/{sessionId}/check-ins`, which needs signed-in club staff for that session and matches only within it, so guessing a code gives an outsider nothing; the ticket screen needs the explorer's own session. Check-in has no rate limit of its own beyond the global one. **Rollback:** `DROP INDEX bookings_session_ticket_uq; ALTER TABLE bookings ADD CONSTRAINT "bookings_ticketCode_unique" UNIQUE (ticket_code);` and restore the 26-character generator; the constraint fails if a code was issued in two sessions, so remove duplicates first. No independent security review was done. |

**Correction recorded during Phase 3:** the Phase 1 docs and prototype said approving a booking could fail with `NO_FREE_SEAT`. That was wrong: a pending request already holds its seat (Q-02, BR-BKG-2), so approval never fails on capacity, and rejecting or cancelling frees a seat for the waitlist. C10, J4 and the prototype were corrected.

### Phase 4 backend changes (approved 2026-12-24)

- **G-14:** environment validation hands the raw values back to `ConfigModule`. Before, the parsed object was returned, and `@nestjs/config` dropped non-scalar values such as `CORS_ORIGINS` from `process.env`.
- **G-15:** the realtime handshake origin-checks cookie sessions only. Bearer handshakes connect whatever `Origin` the client sends. Cross-site WebSocket hijacking needs an ambient credential.
- **G-07:** `discovery.getClub` adds `membershipMode` and the explorer's `explorer` relation.
  - **Module-rule exception, documented here:** `ClubsService` reads `club_follows` (social) and `club_memberships` (community) for this relation, read-only.
  - Those modules depend on clubs, so their services can't be injected without a cycle. Writes stay in their modules.
- **FD-08:** app id `com.hobbi.app` for the iOS bundle identifier and the Android package.
- **FD-09 addendum (2026-12-26):** `expo-location` (~58.0.24, installed with `npx expo install`) is approved for "Use my current location" on native: E02 "Near me" and the E23 profile location. Foreground permission only, asked when the person taps the action; positions are rounded (about 1 km for searches, about 100 m for the profile).
- **G-16:** the `@formatjs` Intl polyfills are approved for native.
- `cn` and `tw-animate-css` are kept (added by `shadcn init`).
