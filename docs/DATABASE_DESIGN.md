# Database Design

Status: **Phase 1 draft, awaiting approval** (2026-12-23). The target is PostgreSQL 17, run locally with Docker and hosted on Neon, using Drizzle ORM and Drizzle Kit. Items marked **[Q-xx]** depend on open questions in [DECISIONS.md](DECISIONS.md).

## 1. Conventions

- **Primary keys:** `id uuid primary key default gen_random_uuid()`. Join tables use composite primary keys.
- **Timestamps:** `created_at` and `updated_at` are `timestamptz not null default now()`. Everything is stored in UTC.
- **Soft deletes:** only where retention needs them, using `deleted_at timestamptz`. Partial indexes exclude deleted rows.
- **Money:** `price_minor integer` plus `currency char(3)` [Q-06].
- **Email:** stored lower-cased, with a unique index on `lower(email)`. No `citext`, so no extension is needed.
- **Statuses:** `pgEnum` types, so state machines are enforced. Transitions are enforced in services; see [BUSINESS_RULES.md](BUSINESS_RULES.md).
- **Polymorphic references** (reports, moderation subjects) use `target_type` plus `target_id` with no foreign key. The service checks that the target exists when the row is written. This is documented per table.
- **Derived data:** stored only where it is justified. Every justified case is listed in §6.
- **Foreign-key delete behaviour:**
  - `restrict` by default.
  - `cascade` only for pure child rows, such as `post_likes` and `user_interests`.
  - `set null` for optional references.
  - User deletion is **anonymization**, not a cascading delete (§7).

## 2. Entity-relationship diagrams

The ERD is split by domain to keep it readable. An entity that appears in more than one diagram is the same table.

### 2.1 Identity, clubs and verification

```mermaid
erDiagram
  users ||--|| user_profiles : has
  users ||--o{ user_interests : picks
  categories ||--o{ user_interests : ""
  categories ||--o{ categories : parent
  users ||--o{ auth_sessions : "signs in"
  users ||--o{ password_reset_tokens : ""
  users ||--o{ club_staff : "acts for"
  clubs ||--|{ club_staff : "owner + managers"
  clubs ||--|| club_settings : ""
  clubs ||--|| club_subscriptions : ""
  clubs ||--o{ club_manager_invitations : ""
  clubs ||--o{ club_locations : ""
  clubs ||--o{ club_verification_requests : ""
  club_verification_requests ||--o{ club_verification_documents : ""
  media ||--o{ club_verification_documents : ""

  users {
    uuid id PK
    text email UK "lower-cased"
    text password_hash "scrypt (auth store)"
    account_type account_type "explorer|club|admin"
    user_status status "active|suspended|pending_deletion|deleted"
    timestamptz email_verified_at
    timestamptz deletion_requested_at
    timestamptz suspended_at
    timestamptz deleted_at
  }
  user_profiles {
    uuid user_id PK,FK
    text display_name
    text username UK
    date date_of_birth "18+ check, Q-05"
    text phone "PII, restricted"
    text bio
    uuid avatar_media_id FK
    text city
    numeric lat
    numeric lng
  }
  clubs {
    uuid id PK
    text slug UK
    text name
    text description
    club_status status "active|suspended"
    verification_status verification_status "unverified|pending|needs_info|verified|rejected"
    text contact_email
    text contact_phone
    text website
    uuid logo_media_id FK
    uuid cover_media_id FK
    uuid created_by FK
    timestamptz suspended_at
    timestamptz deleted_at
  }
  club_staff {
    uuid club_id PK,FK
    uuid user_id PK,FK
    staff_role role "owner|manager"
    club_permission_list permissions "array"
  }
  club_subscriptions {
    uuid club_id PK,FK
    subscription_status status "inactive|active|past_due|canceled"
    timestamptz current_period_end
    boolean cancel_at_period_end
    text provider "nullable, Q-07"
    text provider_ref
  }
  club_verification_requests {
    uuid id PK
    uuid club_id FK
    verification_request_status status "submitted|needs_info|approved|rejected|withdrawn"
    text info_request_note
    text decision_note
    uuid reviewed_by FK
  }
```

### 2.2 Activities, bookings, waitlists and attendance

```mermaid
erDiagram
  clubs ||--o{ activities : publishes
  categories ||--o{ activities : ""
  club_locations ||--o{ activities : "default venue"
  activities ||--o{ activity_series : recurrence
  activities ||--o{ activity_sessions : occurrences
  activity_series ||--o{ activity_sessions : generates
  activity_sessions ||--o{ bookings : ""
  users ||--o{ bookings : "explorer"
  bookings ||--o{ booking_events : history
  bookings ||--o| attendance_records : ""
  bookings ||--o| reviews : ""
  activity_sessions ||--o{ waitlist_entries : ""
  users ||--o{ waitlist_entries : ""
  activity_sessions ||--o{ session_announcements : ""

  activities {
    uuid id PK
    uuid club_id FK
    uuid category_id FK
    text title
    text description
    activity_status status "draft|published|unpublished|archived"
    uuid location_id FK
    int price_minor "0 = free"
    char currency
    int default_capacity
    uuid cover_media_id FK
    boolean unpublished_by_admin
    tsvector search_vector "generated"
    timestamptz published_at
    timestamptz deleted_at
  }
  activity_series {
    uuid id PK
    uuid activity_id FK
    series_frequency frequency "daily|weekly"
    smallint interval
    smallint_list by_weekday "array"
    date starts_on
    date ends_on
    time local_start_time
    int duration_minutes
    text timezone "IANA"
    int capacity
    series_status status "active|ended"
  }
  activity_sessions {
    uuid id PK
    uuid activity_id FK
    uuid series_id FK "nullable"
    date series_slot "local date it was generated for; unique per series"
    timestamptz starts_at
    timestamptz ends_at
    text timezone
    uuid location_id FK "override"
    int capacity "CHECK > 0"
    int reserved_count "CHECK 0..capacity"
    session_status status "scheduled|cancelled|completed"
  }
  bookings {
    uuid id PK
    uuid session_id FK
    uuid explorer_id FK
    booking_status status "pending|approved|rejected|cancelled|expired"
    booking_actor cancelled_by "explorer|club|system"
    text note
    text ticket_code UK "set on approval"
    uuid decided_by FK
    timestamptz decided_at
    text reason "rejection or cancellation"
    timestamptz cancelled_at
  }
  waitlist_entries {
    uuid id PK
    uuid session_id FK
    uuid user_id FK
    waitlist_status status "waiting|offered|accepted|declined|expired|left|removed"
    timestamptz offered_at
    timestamptz offer_expires_at
    uuid offered_by FK "staff, for manual offers"
    uuid booking_id FK "on accept"
  }
  attendance_records {
    uuid booking_id PK,FK
    attendance_status status "present|absent|excused"
    checkin_method method "manual|ticket"
    uuid recorded_by FK
  }
```

### 2.3 Social, community and safety

```mermaid
erDiagram
  users ||--o{ user_follows : follower
  users ||--o{ user_follows : followee
  users ||--o{ club_follows : ""
  clubs ||--o{ club_follows : ""
  users ||--o{ user_blocks : blocker
  users ||--o{ user_blocks : blocked
  clubs ||--o{ club_memberships : ""
  users ||--o{ club_memberships : ""
  users ||--o{ posts : author
  clubs |o--o{ posts : "acting club / community"
  posts ||--o{ post_media : ""
  media ||--o{ post_media : ""
  posts ||--o{ post_likes : ""
  posts ||--o{ post_comments : ""
  users ||--o{ stories : ""
  users ||--o{ reports : reporter

  user_follows {
    uuid follower_id PK
    uuid followee_id PK
  }
  club_follows {
    uuid user_id PK
    uuid club_id PK
    boolean muted
  }
  user_blocks {
    uuid blocker_id PK
    uuid blocked_id PK
  }
  club_memberships {
    uuid id PK
    uuid club_id FK
    uuid user_id FK
    membership_status status "pending|active|rejected|withdrawn|removed|left"
    uuid decided_by FK
  }
  posts {
    uuid id PK
    uuid author_user_id FK
    uuid acting_club_id FK "posting as club"
    uuid community_club_id FK "inside club community"
    text body
    post_visibility visibility "public|followers|members"
    content_status status "active|hidden|removed"
    timestamptz pinned_at
    timestamptz edited_at
  }
  stories {
    uuid id PK
    uuid author_user_id FK
    uuid acting_club_id FK
    uuid media_id FK "unique"
    text caption "up to 200"
    content_status status
    timestamptz expires_at "created + 24 h"
  }
  reports {
    uuid id PK
    uuid reporter_user_id FK
    report_target target_type
    uuid target_id "no FK (polymorphic)"
    uuid club_id FK "community content only, never the club itself"
    report_reason reason "Q-33"
    text details "up to 1000 chars"
    report_status status "open|escalated|dismissed|actioned"
    uuid handled_by FK
  }
```

### 2.4 Messaging, notifications, reviews, media, campaigns and platform

```mermaid
erDiagram
  conversations ||--|{ conversation_participants : ""
  conversations ||--o{ messages : ""
  users |o--o{ conversation_participants : "user side"
  clubs |o--o{ conversation_participants : "club side"
  message_broadcasts ||--o{ messages : "fan-out"
  users ||--o{ notifications : recipient
  users ||--o{ push_devices : ""
  reviews ||--o| review_replies : ""
  clubs ||--o{ reviews : ""
  users ||--o{ media : owner
  media ||--o{ moderation_cases : ""
  clubs ||--o{ campaigns : ""
  campaigns ||--o{ campaign_deliveries : ""
  users ||--o{ audit_logs : actor

  conversations {
    uuid id PK
    conversation_kind kind "user_user|user_club"
    text direct_key UK "u:low:high or c:club:user"
    uuid club_id FK "user_club only"
    timestamptz last_message_at "inbox ordering; null until the first message"
  }
  conversation_participants {
    uuid id PK
    uuid conversation_id FK
    uuid user_id FK "XOR club_id"
    uuid club_id FK
    timestamptz last_read_at "when the position was set"
    uuid last_read_message_id FK "the read position"
    boolean muted
  }
  messages {
    uuid id PK
    uuid conversation_id FK
    uuid sender_user_id FK
    uuid sender_club_id FK "sent as club"
    text client_message_id "idempotency"
    text body
    message_kind kind "text|broadcast|system"
    uuid broadcast_id FK
    timestamptz removed_at "admin removal, Q-38"
    uuid removed_by FK
  }
  message_broadcasts {
    uuid id PK
    uuid club_id FK
    uuid activity_id FK
    uuid session_id FK "null: the whole activity"
    uuid sender_user_id FK
    text body
    int recipient_count
  }
  notifications {
    uuid id PK
    uuid recipient_user_id FK
    notification_type type
    text title "short display text"
    text body "short display text"
    jsonb data "entity refs only"
    timestamptz read_at
  }
  push_devices {
    uuid id PK
    uuid user_id FK
    text expo_push_token UK
    device_platform platform
    timestamptz disabled_at
  }
  reviews {
    uuid id PK
    uuid booking_id UK,FK
    uuid club_id FK
    uuid activity_id FK
    uuid author_user_id FK
    smallint rating "CHECK 1..5"
    text body "up to 2000"
    content_status status
  }
  review_replies {
    uuid review_id PK,FK
    uuid club_id FK
    uuid author_user_id FK "club records only"
    text body "1..2000"
    timestamptz edited_at
  }
  media {
    uuid id PK
    uuid owner_user_id FK
    uuid owner_club_id FK
    media_purpose purpose
    media_kind kind "image|video|document"
    text content_type
    bigint size_bytes
    text storage_key UK
    media_status status
  }
  moderation_cases {
    uuid id PK
    uuid media_id FK
    case_kind kind "initial|appeal"
    case_status status "open|escalated|approved|rejected"
    text appeal_statement
    uuid decided_by FK
  }
  campaigns {
    uuid id PK
    uuid club_id FK
    uuid created_by FK
    campaign_type type "announcement|promotion|activity_reminder"
    campaign_audience audience
    uuid session_id FK "session_participants"
    uuid activity_id FK "optional link"
    text title "1..80"
    text body "1..500"
    campaign_status status
    timestamptz scheduled_at
    timestamptz sent_at
    int recipient_count
    text failure_reason
  }
  campaign_deliveries {
    uuid campaign_id PK
    uuid user_id PK
    uuid notification_id FK "set null when dismissed"
  }
  audit_logs {
    uuid id PK
    uuid actor_user_id FK
    text action
    text target_type
    uuid target_id
    uuid club_id
    jsonb metadata "redacted"
    text request_id
  }
  session_announcements {
    uuid id PK
    uuid session_id FK
    uuid author_user_id FK
    text message "1..500 chars"
    int recipient_count
  }
  notification_keys {
    text key PK "exactly-once sweep notifications"
  }
```

**Implemented in migration `0000_identity_and_auth`:** `users`, `user_profiles` and the auth store tables. The auth store tables follow `@nestjs/authentication`'s store contracts (D-002) and pass its contract suite:
- `auth_sessions`: web sessions, keyed by the SHA-256 of the cookie token.
- `auth_refresh_tokens`: keyed by the SHA-256 of the token.
- `auth_refresh_token_families`: one row per native sign-in, holding its opaque `session_handle` (the access token's `sid` claim), user agent, and revocation, which also covers tokens saved later.
- `auth_email_tokens`: password-reset links.

None of these tables stores a raw token.

**Implemented in M1:** `categories` and `user_interests` (migration `0001`), plus the catalogue data (migration `0002`, Q-21). Test truncation never empties `categories`, because it is reference data shipped by migrations. Anonymization is implemented for the tables that exist (§7); each later milestone extends it for its own tables.

**Implemented in M2** (migration `0003`):
- `media`, with the storage key unique and server-generated (`media/<owner>/<id>`).
- `moderation_cases`, where partial unique indexes allow one open or escalated case per media and one appeal per media.
- `audit_logs`.
- The foreign key `user_profiles.avatar_media_id → media` (on delete set null).

Anonymization now also deletes the account's media and their objects.

**Implemented in M3** (migration `0004`):
- `clubs`, `club_settings`, `club_staff` (one owner per club; permissions as an enum array), `club_manager_invitations` (hashed token; one pending invitation per club and email), `club_locations`, `club_subscriptions`, `club_verification_requests` (one open request per club) and `club_verification_documents`.
- The foreign key `media.owner_club_id → clubs`.

Anonymization removes manager seats and pending invitations, and leaves club-owned media alone. `user_profiles.date_of_birth` is nullable only for admins; the service requires it for explorers and club accounts.

## 3. Constraints and indexes

### Uniqueness and duplicate prevention

| Rule | Constraint |
|---|---|
| One account per email | `unique (lower(email))` on `users` |
| Unique handle | `unique (lower(username))` on `user_profiles` |
| One active booking per explorer and session | `unique (session_id, explorer_id) where status in ('pending','approved')` |
| One active waitlist entry per user and session | `unique (session_id, user_id) where status in ('waiting','offered')` |
| One follow | primary keys on `user_follows (follower_id, followee_id)` and `club_follows (user_id, club_id)` |
| One block | primary key on `user_blocks (blocker_id, blocked_id)` |
| One live membership | `unique (club_id, user_id) where status in ('pending','active')` on `club_memberships` |
| One like | primary key on `post_likes (post_id, user_id)` |
| One review per booking | `unique (booking_id)` on `reviews` |
| One owner per club | `unique (club_id) where role = 'owner'` on `club_staff` |
| One open verification request | `unique (club_id) where status in ('submitted','needs_info')` |
| One direct conversation per pair | `unique (direct_key)` on `conversations` |
| Idempotent message send | `unique (sender_user_id, client_message_id)` |
| One pending invitation per email and club | `unique (club_id, lower(email)) where status = 'pending'` |
| Idempotent campaign fan-out | primary key on `campaign_deliveries (campaign_id, user_id)` |

### CHECK constraints

| Table | Check |
|---|---|
| `user_follows` | `follower_id <> followee_id` |
| `user_blocks` | `blocker_id <> blocked_id` |
| `activity_sessions` | `capacity > 0`, `reserved_count between 0 and capacity`, `ends_at > starts_at` |
| `activities` | `price_minor >= 0` |
| `reviews` | `rating between 1 and 5` |
| `conversation_participants` | exactly one of `user_id` and `club_id` is set: `num_nonnulls(user_id, club_id) = 1` |
| `conversations` | `club_id` is set exactly for `user_club` |
| `messages` | `char_length(body) between 1 and 4000` |
| `posts` | `community_club_id is not null` when `visibility = 'members'`; `acting_club_id` is null or equals `community_club_id`; body at most 5000 characters |
| `post_comments` | body 1 to 2000 characters |
| `stories` | caption at most 200 characters |

### Main indexes

Each is listed with the query it serves.

| Index | Serves |
|---|---|
| `activity_sessions (activity_id, starts_at)` | schedules |
| `activity_sessions (starts_at) where status = 'scheduled'` | discovery and reminder sweeps |
| `activities using gin (search_vector) where status = 'published'` | text search |
| `clubs using gin (search_vector)` | club directory search |
| `activity_sessions (series_id, series_slot) unique where series_id is not null` | idempotent series generation (one session per series and local date) |
| `activity_series (generated_until) where status = 'active'` | daily horizon job |
| `activities (category_id) where status = 'published'` | category browsing |
| `club_locations (lat, lng)` | bounding-box filter |
| `bookings (explorer_id, created_at desc)` | my bookings |
| `bookings (session_id, status)` | club queue and participants |
| `waitlist_entries (session_id, status, created_at)` | FIFO offers |
| `waitlist_entries (offer_expires_at) where status = 'offered'` | expiry sweep |
| `idempotency_keys (key_hash)` primary key, and `(expires_at)` | `Idempotency-Key` lookups and the purge (D-010) |
| `messages (conversation_id, created_at desc, id desc)` | message history |
| `conversation_participants (user_id)` and `(club_id)`, unique `(conversation_id, user_id)` and `(conversation_id, club_id)` | inboxes; one row per side |
| `message_broadcasts (club_id, created_at)` | a club's broadcasts |
| `campaigns (club_id, created_at desc, id desc)` and `campaigns (scheduled_at) where status = 'scheduled'` | campaign history and the scheduling sweep |
| `notifications (recipient_user_id, created_at desc)`, and a partial index `where read_at is null` | unread items |
| `posts (community_club_id, pinned_at desc nulls last, created_at desc)` | club feed |
| `posts (author_user_id, created_at desc)` | profile feed |
| `user_follows (followee_id, created_at)`, `club_follows (club_id, created_at)` and `user_blocks (blocked_id)` | follower lists, audience queries and block checks |
| `user_profiles using gin (search_vector)` | people search (display name and username only) |
| `reports (reporter_user_id, target_type, target_id) unique where status in ('open','escalated')` | one open report per reporter and target |
| `reviews (club_id, created_at desc)` | club reviews |
| `media (status, created_at) where status = 'pending_moderation'` | moderation queue |
| `moderation_cases (status, created_at)` | moderation queue |
| `reports (status, created_at)` and `reports (club_id, status)` | report queues |
| `audit_logs (created_at desc)`, `(actor_user_id)`, `(target_type, target_id)` | audit search |
| `outbox.messages`, `outbox.dead_letters`, `outbox.inbox` | `@nestjs/outbox`'s own schema and indexes (D-017), from migration `0008_outbox` |
| `push_devices (user_id) where disabled_at is null` | a recipient's enabled devices |

## 4. Roles and permissions model

- `users.account_type` is one of `explorer`, `club` or `admin`. It is fixed at registration. An `admin` is created only through the CLI seed [Q-15].
- `club_staff.role` is `owner` or `manager`. `club_staff.permissions` is an array of `club_permission` values [Q-18]:
  - `club.profile`
  - `activities.manage`
  - `bookings.manage`
  - `community.moderate`
  - `messaging`
  - `campaigns.manage`
  - `analytics.view`
  - `exports.download`
- An owner has every permission implicitly, plus the owner-only actions:
  - managing staff
  - verification
  - viewing the subscription
- The full matrix is in [RBAC_MATRIX.md](RBAC_MATRIX.md).

## 5. Lifecycle enumerations

All of these are defined in `schema/enums.ts`, and the diagrams are in [BUSINESS_RULES.md](BUSINESS_RULES.md).

| Enum | Values |
|---|---|
| `user_status` | `active`, `suspended`, `pending_deletion`, `deleted` |
| `club_status` | `active`, `suspended` |
| `verification_status` (on the club) | `unverified`, `pending`, `needs_info`, `verified`, `rejected` |
| `verification_request_status` | `submitted`, `needs_info`, `approved`, `rejected`, `withdrawn` |
| `subscription_status` | `inactive`, `active`, `past_due`, `canceled` |
| `activity_status` | `draft`, `published`, `unpublished`, `archived` |
| `session_status` | `scheduled`, `cancelled`, `completed` |
| `series_status` | `active`, `ended` |
| `booking_status` | `pending`, `approved`, `rejected`, `cancelled`, `expired` |
| `waitlist_status` | `waiting`, `offered`, `accepted`, `declined`, `expired`, `left`, `removed` |
| `attendance_status` | `present`, `absent`, `excused` |
| `membership_status` | `pending`, `active`, `rejected`, `withdrawn`, `removed`, `left` |
| `content_status` | `active`, `hidden`, `removed` |
| `media_status` | `awaiting_upload`, `uploaded`, `pending_moderation`, `approved`, `rejected`, `failed`, `deleted` |
| `case_status` | `open`, `escalated`, `approved`, `rejected` |
| `report_status` | `open`, `escalated`, `dismissed`, `actioned` |
| `campaign_status` | `draft`, `scheduled`, `sending`, `sent`, `cancelled`, `failed` |

## 6. Justified denormalizations

| Column | Why |
|---|---|
| `activity_sessions.reserved_count` | Enforces capacity atomically (§8). Tests reconcile it against the seat holders. |
| `clubs.verification_status` | Every publish and every bookability check reads it. It is written only in the same transaction as the decision on the verification request. |
| `reviews.club_id`, `reviews.activity_id` | These facts never change. They allow indexed listing of a club's reviews without a 3-table join. |
| `conversations.last_message_at` | Orders the inbox. It is updated in the same transaction as the message insert. |
| `activities.search_vector`, `clubs.search_vector` | Generated columns (`GENERATED ALWAYS … STORED`, `simple` configuration), so they cannot drift. |
| `activity_sessions.series_slot` | The local date a series generated the session for, unique per series. It makes generation idempotent and keeps moved or cancelled occurrences from being generated again (BR-ACT-9). |

Like, comment, follower and unread counts are **computed** with indexed `count` queries. Cached counters are added only if measurements show they are needed.

## 7. Deletion and retention (proposed, pending Q-08 and Q-09)

| Entity | On user deletion (after the grace period) | Notes |
|---|---|---|
| `users` and `user_profiles` | Anonymized: email becomes `deleted+<id>@deleted.invalid` (a reserved, undeliverable domain that still passes the API's email schema), PII fields are nulled, `status = 'deleted'` | The row stays, so foreign keys from retained records still resolve. |
| Sessions, tokens and push devices | Hard-deleted | |
| Posts, comments, stories and likes | Hard-deleted, with media objects purged by a job | |
| Bookings, attendance and reviews | Kept with the anonymized author | Clubs keep their history [Q-09]. |
| Messages | Kept for the other participant, with the sender shown as "Deleted user" | [Q-09] |
| Follows, blocks and memberships | Hard-deleted | |
| Reports filed | Kept with the reporter anonymized | Needed for the safety history. |
| Audit logs | Kept for a period legal decides | Append-only. In production, the runtime database role has no `UPDATE` or `DELETE` on them. |
| Verification documents | Purged after the period legal decides, counted from the decision | |
| Rejected media | Purged after the appeal window | [Q-12] |

Clubs are never hard-deleted while they have bookings. A suspended club is hidden from discovery.

## 8. Booking capacity enforcement

**Invariant:** `reserved_count` equals the number of `pending` bookings, plus the `approved` bookings, plus the `offered` waitlist entries, for that session. It never exceeds `capacity`.

**Creating a booking** is one transaction at READ COMMITTED:

```sql
-- 1. Claim a seat atomically. The row lock lasts only for this statement and the commit.
UPDATE activity_sessions s
   SET reserved_count = s.reserved_count + 1
  FROM activities a, clubs c
 WHERE s.id = $session_id
   AND a.id = s.activity_id AND c.id = a.club_id
   AND s.status = 'scheduled' AND s.starts_at > now()
   AND a.status = 'published' AND c.status = 'active' AND c.verification_status = 'verified'
   AND s.reserved_count < s.capacity
RETURNING s.id;
-- 0 rows  ->  roll back. Return 409 SESSION_FULL, or 422 SESSION_NOT_BOOKABLE after a follow-up read to tell which.

-- 2. Insert the booking. The partial unique index rejects a duplicate active booking.
INSERT INTO bookings (session_id, explorer_id, status, ...) VALUES (..., 'pending', ...);
-- A unique violation rolls back the whole transaction, seat claim included, and returns 409 BOOKING_EXISTS.

-- 3. Insert booking_events, the staff notifications, and their push message in the outbox (D-017). COMMIT.
```

**Releasing a seat** (reject, cancel, expire, or a declined or expired offer) happens in one transaction, and **locks in the same order as booking creation**:

1. `SELECT id FROM activity_sessions WHERE id = $session_id FOR UPDATE` locks the session row first. Booking creation also takes this row first, through its conditional `UPDATE`, so a release and a concurrent rebook by the same explorer queue on the session row and cannot deadlock.
2. Change the status with a guard on the current status: `UPDATE bookings … WHERE id = $1 AND status IN (…) RETURNING`. If no row comes back, the booking already moved (409 `INVALID_STATE`).
3. If the waiting list has an entry, **hand the seat to the next entry**: `SELECT … FOR UPDATE SKIP LOCKED LIMIT 1` on `waitlist_entries` ordered by `created_at`, set it to `offered`, and leave `reserved_count` unchanged.
4. If nobody is waiting, run `UPDATE activity_sessions SET reserved_count = reserved_count - 1`.

**Capacity changes:** `UPDATE activity_sessions SET capacity = $new WHERE id = $1 AND reserved_count <= $new`. When no row is updated, the API returns 409 `CAPACITY_BELOW_RESERVED`. The CHECK constraint is the backstop.

**Lock order** (to avoid deadlocks): every transaction that touches seats locks `activity_sessions` first, then `bookings`, then `waitlist_entries`. That covers create, release, offer, accept, join, capacity change, session cancel, the sweeps (which claim sessions, never bookings or entries, with `FOR UPDATE SKIP LOCKED`) and anonymization. *As built in M5:* all of it goes through `SeatLedger` (`apps/api/src/modules/bookings/seat-ledger.ts`). Bookings and waitlist entries reference their session with `ON DELETE RESTRICT`, so no history is ever deleted with a session; series edits leave such sessions alone. As a backstop, transactions that hit a deadlock (`40P01`) or a serialization failure (`40001`) are retried, at most 3 times with jittered backoff.

**Proof plan** (integration tests against real PostgreSQL, not mocks; listed in [TEST_RESULTS.md](TEST_RESULTS.md) once run):

1. 50 concurrent booking requests from distinct explorers on a session with capacity 10. Exactly 10 succeed, 40 return 409 `SESSION_FULL`, `reserved_count = 10`, and the reconciliation query matches.
2. 20 concurrent duplicate requests from the same explorer. Exactly 1 succeeds.
3. Concurrent cancellations and new bookings. The invariant holds after every run, checked over 20 iterations.
4. A seat freed while the waiting list is non-empty goes to exactly one entry, even when cancellations race.
5. Reducing capacity concurrently with new bookings never breaks the CHECK constraint.

## 9. Seed data (development only)

`pnpm --filter api db:seed`:

- Refuses to run when `NODE_ENV=production`, or when the database host does not match the local allowlist.
- Is deterministic: fixed UUIDs, with upserts keyed by them.
- Uses synthetic data only, with `example.com` emails:
  - about 12 categories
  - 3 club accounts owning 4 clubs, with mixed verification states
  - 20 explorers
  - activities with one-off and recurring sessions
  - bookings in every status
  - follows, posts, a conversation, reports and a moderation case
  - 1 admin
- All seeded accounts share a single development password, which is printed only once, on the console.
