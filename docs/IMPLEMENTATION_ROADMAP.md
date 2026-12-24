# Implementation Roadmap

Status: **Phase 1 approved; Phase 2 complete; M1 to M7 complete; M8 in progress.** Each milestone is a verifiable vertical slice, and only one is active at a time. A milestone is done when it meets the brief's Definition of Done (§11): business logic, database, authentication and authorization, validation, Swagger, tests, integration, synchronized contracts and migrations. Its results go into [TEST_RESULTS.md](TEST_RESULTS.md).

**Approval gates:**

- **G1.** Approve the Phase 1 documents and answer the **[schema]** questions in [DECISIONS.md](DECISIONS.md) (Q-01, Q-02, Q-06, Q-07, Q-18).
- **G2.** After F0, approve the outcome of the spikes and the dependency list (D-016).
- **G3.** Approve the MinIO compose service (D-007), or choose another storage setup for development.

## Phase 2: Foundation

### Status (2026-12-23)

| ID | Status | Notes and deviations |
|---|---|---|
| F0 | ✅ Done | Results in [DECISIONS.md § F0 results](DECISIONS.md#f0-results-2026-12-23). Trial code deleted. |
| F1 | ✅ Done | As planned. Error `type` URIs are relative (`/problems/<code>`). |
| F2 | ✅ Done | `db:generate`, `db:check` and `db:migrate` exist. **`db:test:prepare` is replaced by automatic test setup:** the integration and e2e suites create `hobbi_test` if it is missing and migrate it before running. **`db:seed` moves to M1**, when categories exist to seed; seeding bare users now would add little. |
| F3 | ✅ Done | `openapi:check` cannot pass until the generated files are committed, because it fails on uncommitted changes by design. Consumption by web and mobile stays in Phase 4. |
| F4 | ✅ Done, with deferrals | All ten `/v1/auth/*` operations, the PostgreSQL auth store (passes the package's contract suite, concurrency cases included), deny-by-default authorization, throttling, CSRF, mail and the admin CLI. **Deferred to their first consumer:** `AuditLogService` (M2), the outbox (M6), and the club-staff policy helpers (M3, when clubs exist). Until then, authenticated routes act only on the caller's own data (`@Can.Anyone()`). The `pending_deletion` restricted session arrives with `accounts.requestDeletion` in M1. |
| F5 | ✅ Done | Dockerfile, `.dockerignore` and `.github/workflows/ci.yml`. The workflow has **not run on GitHub**: the repository has no remote yet, by your choice. It triggers only on pull requests and on pushes to `main`, so pushing a feature branch alone will not run it. |

| ID | Slice | Contents | Verification |
|---|---|---|---|
| F0 | **Spikes** (code is thrown away) | (a) Zod → `@nestjs/swagger` 12.2: unions, dates, enums, examples, named components, response schemas. (b) `@nestjs/authentication`: can its routes go under `/v1/auth`, can they be documented in Swagger, does a Drizzle store work, how does CSRF work, how does native refresh rotation work, and does the `__Host-`/Secure cookie work when web on `http://localhost:3000` calls the API on `http://localhost:3002` over plain HTTP, in Chrome, Safari and Firefox (with a documented development fallback if not). (c) `@nestjs/storage` S3Disk signing against MinIO. (d) Pick dependency versions that meet the release-age policy. | A short written result per spike in DECISIONS (each D-record becomes Accepted or Revised). |
| F1 | App skeleton | `ConfigModule` with a Zod-validated environment; `.env.example`; port 3002 and `PORT` handling; bind to `0.0.0.0`; shutdown hooks; URI versioning; security headers; CORS allowlist; JSON logger with request IDs and redaction; problem+json filter; `/health/live` and `/health/ready` through terminus; Swagger at `/docs`; remove the sample controller and replace its e2e test | Unit tests for the configuration schema and the filter; e2e tests for health and the 404 problem shape; `pnpm --filter api typecheck lint test test:e2e` |
| F2 | Database | `DatabaseModule` (pg Pool and drizzle); `drizzle.config.ts`; the scripts `db:generate`, `db:migrate`, `db:seed`, `db:test:prepare` (creates `hobbi_test` if it is missing and is non-destructive); integration test harness (migrate, then truncate between tests); readiness check against the database | Integration test: migrate a clean `hobbi_test`; readiness returns 503 when the database is stopped |
| F3 | Contracts pipeline | Base `tsconfig` in `@hobbi/config`; builds for `@hobbi/validation`, `@hobbi/types` and `@hobbi/api-client` (dist output and `exports`); `openapi:export`, `openapi:generate`, and `openapi:check` as a turbo task; a Swagger completeness test (API_STANDARDS §13) | `pnpm openapi:check` is clean; the completeness test passes; the packages build; their `.d.ts` files compile under TypeScript 5 |
| F4 | Auth and cross-cutting | Users, profiles and auth store tables plus migration; register, login, logout, refresh, sessions, password reset and change; deny-by-default authorization with the policy helpers (club staff resolver); throttling; CSRF; `AuditLogService`; outbox table and worker skeleton; mail transport (logged in development); admin CLI seed | Unit tests for policies and age validation; e2e tests for each auth flow, for both cookie and bearer; revocation; CSRF rejection; rate-limit 429; no secrets in logs |
| F5 | Delivery tooling | `apps/api/Dockerfile` (multi-stage, builds from the repo root using `pnpm deploy`; non-root user; `HEALTHCHECK`); `.dockerignore`; `.github/workflows/ci.yml` (`pnpm install --frozen-lockfile`, then lint, typecheck, build, unit tests, integration and e2e tests against a postgres:17 service, `openapi:check`, `docker build`) | A local `docker build` passes; the container responds on `/health/ready` against the compose database; CI YAML linted locally (the workflow is not pushed until you ask) |

## Phase 3: Features (in dependency order)

### Status

| ID | Status | Notes |
|---|---|---|
| M7 | ✅ Done, with hand-offs | Delivered: 12 `social.*` operations, plus `safety.createReport`, `safety.blockPerson`, `safety.unblockPerson` and `safety.listBlocks`. Also one person-visibility rule (blocks, account type and status) for every list, count and lookup; avatars hidden between blocked users; follow and block serialized per pair; people search on names only; followed clubs in recommendations; anonymization of the social graph. **Hand-offs:** reports are only queued until M13 (the admin queue; until then a report stays `escalated`, so the same target cannot be reported twice by one person); club-scoped reports and membership anonymization in M9; muting's effect on the feed and campaigns in M9 and M11; blocks on messaging in M8; every new people surface uses `visiblePerson`. Q-33 and Q-34 decided with their defaults (the proposed reason list; a block does not cover the club inbox). |
| M6 | ✅ Done, with hand-offs | Delivered: the six `notifications.*` operations and `attendance.sendAnnouncement`; the transactional outbox (`@nestjs/outbox`, D-017) with Expo push delivery, retries, dead letters and `DeviceNotRegistered` handling; reminders at 24 h and 2 h, each sent once; producers for bookings, waitlist offers, session changes and cancellations, announcements, and verification and moderation decisions. **Hand-offs:** realtime notification events (M8); membership, message, campaign and review notifications with their milestones; Expo receipts polling (not yet). Q-31 and Q-32 decided with their defaults (no offer-expiry reminder, no expiry notifications). |
| M5 | ✅ Done, with hand-offs | Delivered: 9 `bookings.*`, 7 `waitlists.*` and 3 `attendance.*` operations; the seat ledger (DATABASE_DESIGN §8) with its five-case concurrency proof; FIFO waitlist offers; tickets and calendar files; phone disclosure; the bookings sweep; `Idempotency-Key` on `bookings.create` and `media.initiateUpload` (`@nestjs/idempotency` with a PostgreSQL store); and the M4 hand-offs (session-cancel cascade, series edits around booking history, explorers keep seeing their bookings, recommendations use bookings). **Moved to M6:** `attendance.sendAnnouncement` (notification-only, BR-ATT-3). **Hand-offs:** notifications for every booking change (BR-BKG-11, M6, through the outbox). Q-28 to Q-30 decided with their defaults (late seats return to open booking, no hoarding limit, seats released at anonymization). |
| M4 | ✅ Done, with hand-offs | Delivered: 13 `activities.*` operations and 5 `discovery.*` operations (search activities, recommendations, activity details, schedule, club search), the `activity_cover` upload purpose, recurring series with a daily horizon job, DST-safe local times, full-text and geo search, and a seeded activity. **Hand-offs:** booking checks and the cancellation cascade (M5), change notifications (M6), followed clubs in recommendations (M7), and the admin unpublish (M13). See DECISIONS, M4 notes. Q-25 to Q-27 decided with their defaults (no archive endpoint, `priceMax` needs `currency`, accent-sensitive search). |
| M3 | ✅ Done | Delivered: 17 `clubs.*` operations, `discovery.getClub`, 3 `subscriptions.*`, 3 `verification.*` and 5 admin verification operations, the club upload purposes, `ClubAccess`, Q-24, and dev seed clubs. Also fixed in M2 code: the upload URL could overwrite validated media (now a staging key); parallel `complete` calls could fail valid uploads (now one claimed validation); club media is authorized by club role. |
| M2 | ✅ Done, with deferrals | Delivered: the five `media.*` operations, the five `admin.*ModerationCase*` operations, `AuditLogService`, signed cursor pagination, avatars on `PATCH /v1/me`, hourly sweeps (stale uploads, rejected-media purge), and media purging during anonymization. Image metadata is stripped except orientation (Q-23). **Deferred:** `Idempotency-Key` on uploads (M5), decision notifications (M6), opening the other upload purposes (M3, M9), and video metadata stripping (M9). |
| M1 | ✅ Done | Delivered: the category catalogue (data migration, Q-21), `discovery.listCategories`, and the five `accounts.*` operations. The pending-deletion restriction is deny-by-default for all future routes. The anonymization sweep runs hourly and is safe on several instances. `db:seed` is in place. BR-ACC-9 (club owners with future bookings) was settled more broadly in M3 by Q-24: an account that owns any club cannot request deletion. M5 extended anonymization to bookings and waitlists. |

| ID | Modules | Key tests beyond the standard set |
|---|---|---|
| M1 | Categories, Accounts (profile, interests, deletion request and cancellation, plus the anonymization job) | Under-18 rejected; deletion grace period; anonymization leaves no personal data |
| M2 | Media (initiate, complete, get, delete, appeal) and the admin moderation queue, plus `avatarMediaId` on `PATCH /v1/me` | Signed-URL scope and expiry; magic-byte mismatch rejected; pending media hidden from non-owners; no public URL ever. **Extend anonymization:** purge the deleted user's media objects. |
| M3 | Clubs (register, profile, locations, settings, staff and invitations, dashboard v1), Subscriptions (admin-set), Verification (submit, respond, and admin review) | Cross-club access denied for every club-scoped route; owner-only actions; access to verification documents restricted and audited. **Open upload purposes** `club_logo`, `club_cover`, `activity_cover` and `verification_document`, with club ownership checks. Verification documents skip public moderation (BR-MED-4). Verification documents stay reachable only through the admin endpoint, never through `media.get`. Add `application/pdf` sniffing for the `document` kind. |
| M4 | Activities, sessions and series; Discovery (search, geo, filters, recommendations, public details) | Publish gates (verified, subscription, session present); drafts invisible to the public; series editing leaves booked sessions alone; search and geo correctness **Open upload purpose** `activity_cover`. **Subscription gate:** publishing requires an `active` subscription (Q-07). |
| M5 | Bookings, Waitlists, Attendance | **Concurrency suite (DATABASE_DESIGN §8)**; every state transition, including illegal ones; phone disclosure; ICS and ticket only when approved; offer expiry and hand-over. **Extend anonymization:** bookings are kept, with the author anonymized. |
| M6 | Notifications (in-app, push devices, Expo push through the outbox), reminders, announcements (`attendance.sendAnnouncement`, moved from M5), and the booking notifications of BR-BKG-11 (`booking_events` already records each change) | Outbox retry and backoff; reminder sent only once; `DeviceNotRegistered` disables the device |
| M7 | Social (follows, friends, mutual connections, mute), Safety (blocks, reports) | Blocks enforced across social and people search; clubs cannot follow. **Extend anonymization:** delete follows, blocks and memberships. **Media visibility:** avatars are hidden between users who block each other. |
| M8 | Messaging (REST and Socket.IO gateway), broadcasts | Handshake authentication; room isolation; read receipts; idempotent sends; tests from WEBSOCKET_EVENTS.md. The pending-deletion restriction (an HTTP interceptor) does not cover Socket.IO: the handshake must refuse `pending_deletion` and `suspended` accounts itself. **Evict removed managers** from club inbox rooms immediately (BR-CLB-4). |
| M9 | Community (posts, media links, likes, comments, stories, memberships, pin and hide, club reports and escalation) | Visibility matrix (public, followers, members, blocked); moderation permissions. **Extend anonymization:** delete posts, comments, stories and likes. **Open upload purposes** `post` and `story`, the first to accept video. **Media visibility:** post and story media follows the visibility of its post or story (`MediaService.canView`). **Strip video metadata** (QuickTime/MP4 location and other `udta`/`meta` atoms) before post and story video goes live, because Q-23 covers images only so far. |
| M10 | Reviews | Eligibility rules; one review per booking; reply permissions. **Extend anonymization:** keep reviews, with the author anonymized. |
| M11 | Campaigns | Audience resolution (muted followers excluded); idempotent fan-out; scheduled send and cancel |
| M12 | Analytics and Exports | Aggregates match seeded fixtures; CSV injection escaping; exports audit-logged; no phone numbers outside the disclosure rule |
| M13 | Administration (dashboard, statistics, users, clubs, activities, reports, campaigns, audit logs) | Every admin write audited in the same transaction; admins cannot suspend admins **Media visibility:** a suspended user's approved media is hidden. Admin club suspend and restore (`admin.suspendClub`); ownership transfer stays a support process (Q-19, Q-24). **Media visibility:** a suspended club's approved logo and cover are hidden (the club itself already answers 404). |

Each milestone adds its tables through a **reviewed migration**, extends the seed data, regenerates contracts (`openapi:check` is clean), and updates FEATURE_MATRIX and TEST_RESULTS.

## Phase 4: Integration and QA

- Cross-module journeys:
  - Register as a club, get verified and subscribed, publish, have explorers book, approve, check in, and review.
  - A waitlist under contention.
  - Messaging and notifications end to end over Socket.IO.
  - Moderation: an upload is rejected, appealed and then approved.
- An authorization sweep: a generated test calls every operation as each role (anonymous, explorer, another club's staff, a manager without the permission) and asserts that it is denied.
- Swagger checked against behaviour: contract tests parse every e2e response through its OpenAPI schema.
- Migrations run on a clean database and the seed runs twice, proving it is idempotent.
- Workspace-wide `pnpm lint typecheck build test`. Web still builds unchanged, and mobile still typechecks and lints.
- Client consumption: compile a typed smoke import of `@hobbi/api-client` under the web and mobile TypeScript settings. Optionally, with approval, add the workspace dependency to each app.
- The Docker image: build, boot with `PORT=8080`, liveness and readiness, graceful SIGTERM, and a scan of the image for secrets.
- R2 or MinIO: the presigned flows run against the configured development storage. An unconfigured provider is reported as **not run**, never as passed.

## Out of scope for this phase

- Web and mobile UI.
- Live deployments, account linking (including Observe), provisioning paid services, and publishing mobile builds.
- Integrated payments.
- AI or ML features.
