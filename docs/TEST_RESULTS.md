# Test Results

This file records only checks that were actually run, newest first. A check that hasn't been run is listed under **Not run**, never as passed.

## 2026-12-24: Phase 4 (integration and quality assurance)

Committed on `feat/backend-foundation` after M12 (`faa7f7e`). Q-60 decided with its default. Nothing is pushed: the repository has no remote.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build --force` | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks; `build` includes `next build` for web. Lint has 4 warnings, all in code from before Phase 4. `expo lint` passes. |
| `pnpm test` (unit) | ✅ 262: validation 196, api-client 4, API 62 (2 new in `env.spec.ts`) |
| `pnpm test:int` | ✅ 64 |
| `pnpm test:e2e` | ✅ 273 in 22 files, with no contract violations. New files: `contract`, `journeys`, `authorization-sweep`. |
| `pnpm --filter api test:contract-coverage` | ✅ 193 of 193 operations answered with a documented 2xx |
| `pnpm check:clients` | ✅ web and mobile compile the typed client under their own tsconfig; api-client, types and validation have no server-only imports |
| OpenAPI generation | ✅ Deterministic: two runs give identical hashes. `openapi:check` compares with git, so it can pass only after the commit; the diff contains only the changes below. |
| `drizzle-kit check` | ✅ |
| `apps/web`, `apps/mobile` | ✅ No changes |

**Defects the Phase 4 checks found, all fixed in the source:**

- `analytics.*` could answer 404 for an unknown club, but that status wasn't documented. It is now.
- Optional-auth routes answer 403 to a pending-deletion account; that is now documented.
- `auth.register` and `auth.login` documented `User-Agent` as a *required* header parameter, so generated clients would demand it. It is now read through a `@UserAgent()` decorator and is no longer in the spec.

**Contract check (`test/support/contract.ts`):**

- Every e2e response is validated against the committed `openapi.json`: the documented status, the content type, and the JSON body against the schema. OpenAPI 3.0 `nullable` is converted to JSON Schema, then to Zod with `z.fromJSONSchema`. This works independently of the API's own Zod schemas.
- **Self-tests:** the converter handles nullable, enum and `allOf` refs. It rejects an undocumented 418, a body that breaks the schema, `text/html` where JSON is documented, and a malformed problem body. A literal route wins over a parameterized one.
- **Mutation:** corrupting the spec each of these ways is caught:
  - a required field added to `PersonView`;
  - 404 removed from `getPerson`;
  - a number retyped as a string.

**Authorization sweep (`test/authorization-sweep.e2e-spec.ts`):**

- **Coverage:** a table lists all 193 operations, and the test fails if one is missing.
- **Anonymous:** every operation that requires authentication answers exactly 401.
- **Other roles:** each must be refused with 403 or 404 wherever the table says so. The roles are an unrelated explorer, another club's owner, and a club manager with no permissions.
- **Pending deletion:** an account awaiting deletion gets exactly 403 outside the 8 account routes it keeps.
- **Fixtures:** real objects of every kind, reached through real path parameters.
- **Mutation:** each of these, removed alone, makes the sweep fail:
  - the follower-list staff check;
  - the pending-deletion interceptor;
  - the campaigns-list permission.

**Cross-module journeys (`test/journeys.e2e-spec.ts`):**

1. **Club lifecycle:** create a club; publishing is refused while the club is unverified. A PDF is uploaded to MinIO; rejection notifies the owner; the owner resubmits and it is approved. Publishing is refused without a subscription; the admin grants one and the activity is published. A booking is approved, then ticketed and checked in. A review is posted and the club replies. Analytics and the admin view agree.
2. **Waitlist:** an offer races a direct booking for the last seat, and exactly one wins; `reconcile` finds nothing to repair.
3. **Socket.IO:** a notification is delivered after the outbox relay runs; a message is delivered in both directions; read receipts arrive.
4. **Moderation:** rejection, appeal and approval; the avatar becomes visible.
5. **Community and campaigns:** a post is pinned and unpinned; a campaign is scheduled and then cancelled.

**Production-mode image (`hobbi-api:p4`):**

- **Setup:** NODE_ENV=production against a throwaway TLS Postgres with `DATABASE_SSL=require`. Secrets were generated with `openssl`, never printed, and deleted afterwards.
- **Port and health:** PORT=8080; live, ready and `/docs` 200; uid 1000; Docker health "healthy".
- **API:** register 201, login, `/v1/me` 200.
- **Readiness:** with the database stopped, ready returns 503 naming `database: down` while live stays 200; it recovers when the database is back.
- **Shutdown:** SIGTERM with a socket connected closes the client's transport and the process exits 0 within a second.
- **Logs and errors:** no password, token, email or stack trace in the logs; 404 and malformed JSON return clean problem+json.
- **Image contents:** no `.env`, `.git`, `src`, tests, docs or dev tools; no private keys outside dependency READMEs.
- **Cleanup:** the containers were removed.

**Migrations and seed on a clean database:**

- **Migrate:** 16 migrations and 53 tables; a second run is a no-op.
- **Seed:** a second run changes no counts.
- **Safety:** the seed refuses production and remote hosts with exit code 1.
- **Cleanup:** the database was dropped.

**Environment loading (`env.spec.ts`):**

- Each insecure production setting, on its own, is refused at startup.
- Every variable in the schema appears in `.env.example`. Hiding one from `.env.example` makes the test fail.

### Traceability

| Requirement | Evidence | Result |
|---|---|---|
| **Phase 4** | | |
| Cross-module workflows | `journeys.e2e-spec.ts` (5 journeys) and the per-module suites | ✅ pass |
| Authorization and ownership boundaries | `authorization-sweep.e2e-spec.ts` (all 193 operations), plus the access tests in each module suite | ✅ pass |
| Concurrent booking requests | `bookings-concurrency.e2e-spec.ts`: 50 explorers race for 10 seats; duplicate requests; cancellation, waitlist and capacity races; journey 2 | ✅ pass |
| Database transactions | `notifications.e2e-spec.ts`: a rolled-back change leaves no notification or outbox message. `admin.e2e-spec.ts`: a refused action leaves no audit record. M12: a refused export writes no row. `outbox-store.int-spec.ts` | ✅ pass |
| Real-time messaging and notifications | `realtime.e2e-spec.ts`, `messaging.e2e-spec.ts`, `notifications.e2e-spec.ts`, journey 3 | ✅ pass |
| Swagger matches actual behaviour | Contract check on every e2e response, 193 of 193 covered, `openapi-completeness.e2e-spec.ts` | ✅ pass |
| Migrations and seed data | Clean database, twice each; `drizzle-kit check` | ✅ pass |
| Workspace lint, build, typecheck, tests; clients still build | The table above; web `next build`, mobile lint and typecheck; no changes under `apps/web` or `apps/mobile` | ✅ pass |
| Docker image, liveness and readiness, clean-database migrations | Production-mode image run above; migrations and seed on a clean database (the `hobbi_p4_migrate` run) | ✅ pass |
| Generated contracts consumed by web and mobile, no server-only imports | `pnpm check:clients` | ✅ pass. Only type-level: no app bundles the client yet (no feature UI). |
| Port, graceful shutdown, health checks, environment loading, no secret leakage | Production-mode image run; `env.spec.ts` | ✅ pass |
| R2 against a configured development equivalent | MinIO (S3 API) in the media, community and journeys suites | ✅ MinIO passes. **R2 itself: not run** (not configured). |
| CI pipeline | `.github/workflows/ci.yml` parses; every step was run locally | **Not run on GitHub Actions** (no remote) |
| Sentry | n/a | **Not integrated**: it needs SDK approval (DEPLOYMENT.md) |
| **§10 Deliverables** | | |
| NestJS API, scaffolds preserved | `apps/api`; web and mobile unchanged | ✅ |
| Drizzle schema, migrations, safe seed | 16 migrations, checked as above | ✅ |
| Dockerfile and isolated Compose | The `hobbi-api:p4` run; `docker-compose.yml` (Postgres on 5433, MinIO) | ✅ |
| `@hobbi/types`, `@hobbi/validation`, `@hobbi/api-client` | Generated types, 196 validation tests, 4 client tests, `check:clients` | ✅ |
| Swagger, exportable OpenAPI, generation and drift check | `openapi:generate` (deterministic), `openapi:check`, contract check | ✅ (`openapi:check` passes after the commit) |
| Unit, integration, e2e and concurrency tests | 262 / 64 / 273 | ✅ |
| Environment templates and per-environment instructions | `.env.example` (completeness tested), LOCAL_DEVELOPMENT.md, DEPLOYMENT.md | ✅ |
| Root workspace commands | `package.json`, LOCAL_DEVELOPMENT.md | ✅ |
| GitHub Actions and deployment guide | `ci.yml`; DEPLOYMENT.md covers Railway, Neon, R2, Upstash (not used in v1), Vercel, EAS, DNS and Sentry | ✅ written; **not run on GitHub**; nothing deployed |
| The 13 documents in `docs/` | All present and updated for Phase 4 | ✅ |
| **§11 Definition of Done** | | |
| Business logic, database operations | Module e2e suites M1–M13 | ✅ |
| Authentication and authorization enforced | The sweep and module suites | ✅ |
| Input and output validation | Zod pipes for input; the contract check validates every response | ✅ |
| Swagger complete | `openapi-completeness`, 193 of 193 contract coverage | ✅ |
| Automated tests pass | The table above | ✅ |
| Integration with dependent modules | Journeys and the outbox and Socket.IO suites | ✅ |
| Types and client in sync, consumable by both clients | Deterministic generation; `check:clients` | ✅ |
| Migration, seed, authorization, concurrency, validation and error tests | The sections above | ✅ |
| No unnecessary packages, UI changes, unapproved live services or insecure defaults | Dependencies limited to D-016 and approved additions; no app changes; no live services; the production environment refuses insecure settings | ✅ |

**Not run:** GitHub Actions (no remote); Cloudflare R2 (MinIO stands in); bundling the client inside the web and mobile apps (no feature UI yet); Sentry (not integrated); live deployment (not authorized).

## 2026-12-24: M12 (analytics and exports)

Committed on `feat/backend-foundation` after M11 (`b8c7ebc`). Nothing is pushed: the repository has no remote.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks. Lint has 4 warnings, all in code from before M5. |
| `pnpm test` (unit) | ✅ 256: validation 196, api-client 4, API 60 (8 new for the CSV writer) |
| `pnpm test:int` | ✅ 64 |
| `pnpm test:e2e` | ✅ 260: 5 new analytics and export tests, listed below |
| Contract | ✅ 193 operations, each matching FEATURE_ENDPOINT_MATRIX exactly: 5 `analytics.*` and 3 `exports.*` added. Generation is deterministic; `openapi:check` runs after the commit. |
| Migrations | ✅ None needed; `drizzle-kit generate` finds no changes. |
| Rebuilt image, fresh database | ✅ 16 migrations; ready with jobs on; analytics and an export 401 anonymously; no error logged; exit code 0. The temporary database was dropped. |
| Mutation checks | ✅ Each of these, removed alone, makes a test fail: the `bookings.manage` gate on the phone column, the disclosure window, approved-only (and replacing their AND with OR), the export audit write, the follower-export visibility rule, the participants' approved filter, the approved filter on filled seats, the muted count, excused excluded from the attendance rate, and the `+`/`-` formula escape. |

**M12 end-to-end cases:**

- **The fixture checks every figure exactly:**
  - **Overview:** 10 bookings requested, 8 approved, 1 rejected, 1 cancelled by the explorer.
  - **Sessions:** 2 sessions and 1 cancelled, 20 seats with 6 filled (0.3).
  - **Attendance:** present, absent and excused 1 each, a rate of 0.5.
  - **Participants:** 5 unique, 1 repeat, 4 new and 1 returning (a booking 60 days before the range).
  - **Followers:** 3 followers, 1 muted, 1 new on day −5 and 2 today.
  - **Other:** 1 member, 1 review averaging 4.
  - **Booking statistics:** 11 daily rows. Activity statistics per activity, including a cancelled-only and an out-of-range one.
  - **Ranges:** `from` after `to`, and more than 366 days, get 400.
- **Phone numbers:**
  - With `bookings.manage` there is a phone column, filled only for the approved booking inside the window (`'+36…`).
  - It is empty for a pending booking with a phone on file, and for an approved one whose window has closed.
  - With `exports.download` alone there is no column and no number anywhere.
  - No email addresses in any file.
- **Audit:** each export writes one row with its range, row count (9, 9, 6) and whether phones were included. A refused export (lapsed subscription) writes none.
- **Injection and quoting:** names starting with `=HYPERLINK(…)`, `+`, `-` or `@` come back prefixed with `'`. Tabs, commas, quotes and CRLF inside names round-trip intact, and every row keeps 7 cells.
- **Anonymized:** an anonymized explorer shows as "Deleted user" with no phone.
- **Followers export:** equals `social.listClubFollowers` for a staff member who blocked one follower (2 rows), while the owner gets all 3.
- **Access:** a manager without `analytics.view`, an explorer and another club's owner get 403; an unknown club 404. A lapsed subscription gets 422 for analytics and exports, and a suspended club keeps both (200).
- **Date range:** taken from the database's UTC date, so a run crossing midnight stays consistent.

## 2026-12-24: M11 (campaigns)

Committed on `feat/backend-foundation` after M10 (`3f25ee5`). Nothing is pushed: the repository has no remote.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks. Lint has 4 warnings, all in code from before M5. |
| `pnpm test` (unit) | ✅ 247: validation 191, api-client 4, API 52 |
| `pnpm test:int` | ✅ 64 |
| `pnpm test:e2e` | ✅ 255: 4 new campaign tests, listed below |
| Contract | ✅ 185 operations, each matching FEATURE_ENDPOINT_MATRIX exactly: the 7 `campaigns.*` operations and `admin.listCampaigns` added. Generation is deterministic; `openapi:check` runs after the commit. |
| Migrations | ✅ `0015` (campaigns, campaign deliveries, three enums) generated; a further `drizzle-kit generate` finds no changes. Applied to the development database. |
| Rebuilt image, fresh database | ✅ Rebuilt after the review fixes: 16 migrations; ran with jobs on for over a minute (the campaign sweep ran with no error); a campaign and the admin campaign list 401 anonymously; exit code 0. The temporary database was dropped. |
| Mutation checks | ✅ Each of these, removed alone, makes a test fail: any audience clause (mute for promotions, active members, the 12-month window, past sessions only, approved bookings, approved session participants, active accounts); promotions to followers only; the reminder schedule check; any check repeated at delivery (club active, subscription active, reminder session not started); chaining the next batch. |

**M11 end-to-end cases:**

- **The audience matrix** covers 15 people:
  - **who:** a follower, a muted follower, an active member, a pending member, and participants approved 1 month ago and 13 months ago;
  - **bookings that don't count:** pending and cancelled ones, a pending booking in the upcoming session, and an approved one in another session;
  - **accounts that are excluded:** suspended, awaiting deletion and deleted;
  - plus a stranger.
- **Expected recipients:**
  - A promotion to followers reaches the follower alone; an announcement to followers adds the muted follower.
  - Announcements to members reach the active member; to past participants, the recent participant.
  - Session participants, and an activity reminder for that session, reach its approved participant only.
  - Promotions to members, past participants or session participants get 400 (Q-16).
  - Every campaign ends `sent` with the right count, and notifications carry the title, text and ids.
- **Delivery and retries:**
  - An `Idempotency-Key` replay returns the same 202. Extra relay runs and two direct re-dispatches still leave one delivery and one notification per person, and sending again gets 409.
  - Scheduling in the past gets 422. A future schedule is not started early. Two concurrent sweeps start a due campaign once, and cancelling a sent campaign gets 409.
  - Cancelling while the sweep runs (5 rounds): either cancelled with no deliveries, or 409 and `sent`.
  - A lapsed subscription, or a suspended club, between scheduling and delivery ends `failed` with a reason and no deliveries.
  - A reminder scheduled after its session's start gets 422; one whose session started before delivery ends `failed`.
  - **Batches:** with a batch size of 2, five followers are reached through chained messages plus a direct re-dispatch, each exactly once (count 5).
  - Dismissing a campaign notification works, and anonymizing a recipient deletes their delivery rows while the count stays.
- **Rules and access:**
  - A reminder to followers, `session_participants` without a session, a session with `followers`, a title over 80 and text over 500 characters get 400. Another club's session or activity gets 422.
  - A manager without `campaigns.manage` and an explorer get 403, and another club's owner gets 404.
  - Editing a draft works; an edit that breaks the type rules gets 422. Cancelling a draft gets 409.
  - An unpaid club gets 422 `SUBSCRIPTION_REQUIRED` for create and send, while its history stays readable. A suspended club gets 422 for send.
  - Once sent, editing and deleting get 409. A draft can be deleted.
  - `admin.listCampaigns` filters by club; club accounts get 403. The dashboard counts sent and still-sending campaigns.

## 2026-12-24: M10 (reviews)

Committed on `feat/backend-foundation` after M9 (`faaacb8`). Nothing is pushed: the repository has no remote.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks. Lint has 4 warnings, all in code from before M5. |
| `pnpm test` (unit) | ✅ 241: validation 185, api-client 4, API 52 |
| `pnpm test:int` | ✅ 64 |
| `pnpm test:e2e` | ✅ 251: 3 new review tests, listed below |
| Contract | ✅ 177 operations, each matching FEATURE_ENDPOINT_MATRIX exactly: the 4 `reviews.*` operations added. Generation is deterministic; `openapi:check` runs after the commit. |
| Migrations | ✅ `0014` (reviews, review replies) generated; a further `drizzle-kit generate` finds no changes. Applied to the development database. |
| Rebuilt image, fresh database | ✅ Rebuilt after the review fixes: 15 migrations; ready with jobs on; your reviews and posting a review 401 anonymously, an unknown club's reviews 404; no error logged; exit code 0. The temporary database was dropped. |
| Mutation checks | ✅ Removing any of the 5 eligibility clauses (own booking, approved, ended, not absent, active club), the active-status or suspended-author summary filters, the block filter in the list or its moderator exception, the first-reply-only rule, or the skip for anonymized authors makes a test fail. |

**M10 end-to-end cases:**

- **Eligibility:**
  - Refused with 422 `REVIEW_NOT_ALLOWED`: a session that has not ended; pending, rejected and cancelled bookings; attendance recorded as absent.
  - Someone else's booking and an unknown booking get 404. A rating of 0, 6 or 2.5, or text of 2001 characters, gets 400.
  - Allowed: present, excused, and no attendance record.
  - A second review gets 409, and two concurrent submissions get 201 and 409. A club account gets 403.
  - A suspended club takes none (404), and takes them again once restored.
- **Listing and summary:**
  - Four reviews give an average of 4 with their distribution, newest first, and paging gives no repeats.
  - A viewer's block hides one review from their list, but their summary stays the same.
  - A suspended author's review leaves the list and the summary, and returns on restore.
  - An anonymized author's review shows with `author: null` and still counts.
  - A review reported by the club's own staff goes to the admins (`escalated`), and its author reporting it gets 422. The admins' removal drops it from the summary, and the author's own list shows it `removed` with no text.
  - The dashboard counts active reviews, and a suspended club's reviews get 404.
- **Replies:**
  - A manager without `community.moderate`, another club's owner and the explorer get 403; an unknown review gets 404.
  - The owner still sees the review in the club's list after the reviewer blocked them (Q-49), and the first reply is created. An edit sets `editedAt`, and the staff member's id never appears.
  - Exactly one `review.replied` notification reaches the reviewer; an anonymized reviewer gets none. A suspended club cannot reply (422).

## 2026-12-24: M9 (community: posts, comments, stories, memberships, community reports)

Committed on `feat/backend-foundation` after M13 (`aa7ad5a`). Nothing is pushed: the repository has no remote.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks. Lint has 4 warnings, all in code from before M5. |
| `pnpm test` (unit) | ✅ 236: validation 180 (examples of the new contracts included), api-client 4, API 52 (4 new for the video metadata stripper) |
| `pnpm test:int` | ✅ 64 |
| `pnpm test:e2e` | ✅ 248: 12 new community tests, listed below; the M2 media test now expects `post` uploads to be open, and a video avatar to be refused |
| Contract | ✅ 173 operations, each matching FEATURE_ENDPOINT_MATRIX exactly: 26 `community.*` and 3 `safety.*` operations added. Generation is deterministic; `openapi:check` runs after the commit. |
| Migrations | ✅ `0013` (memberships, posts, post media, likes, comments, stories; three enums) generated; a further `drizzle-kit generate` finds no changes. Applied to the development database. |
| Rebuilt image, fresh database | ✅ Rebuilt after the review fixes: 14 migrations; ready with jobs on; the feed and creating a post 401 anonymously, an unknown post 404; no error logged; exit code 0. The temporary database was dropped. |
| Mutation checks | ✅ Removing any one of 11 visibility clauses fails the suite: the post block clause and its club exception (Q-34), followers, members, hidden status, author active, the moderator override (Q-45), the comment block clause, the story follow and approved-media clauses, and media access through content. Undoing the members-paging fix or the double-tap guard fails its test too. |

**M9 end-to-end cases:**

- **The visibility matrix:**
  - **Viewers:** anonymous, the author, a follower, a member, a stranger, club staff, a moderator the author blocked (who sees everything, Q-45), a person the author blocked, and a person who blocked the author.
  - **Posts:** public, followers-only, members-only, and a hidden public post, all in a community.
  - **Checked for each pair:** the post, the club list, the person list, the comments and the media, against the expected set.
  - **Suspension:** a suspended author's posts disappear for everyone else, and the matrix holds again after restore.
- **Posting rules:**
  - A club account without `actingClubId`, and a non-member posting in a community, get 403.
  - `members` without a community, blank text and 5001 characters get 400.
  - Posting as a club puts the post in that club's community.
  - Someone else's media, an avatar, an unknown id and media already used get 422.
  - The author sees media still in moderation; others see only approved media.
  - Two posts racing for one media item get 201 and 422.
  - Blocking the manager who wrote a club post leaves the club's post visible (Q-34).
- **Editing and deleting:** only the author edits; staff and other people get 403. Moderators delete community posts, and the media goes with them.
- **Likes and comments:**
  - Likes are idempotent with counts and `liked`; club accounts get 403.
  - Club comments show as the club.
  - A person the author blocked cannot comment (404), and blocked commenters are hidden from each other.
  - Comments are deleted by their author or the post's author; another club's owner gets 403.
- **Pins and hiding:**
  - At most 3 pins (409 for a fourth); pinning is idempotent; a manager without `community.moderate` gets 403.
  - Pinned posts come first on page one, and later pages carry no repeats.
  - Hiding unpins the post, removes it for anonymous callers and is audit-logged; unhiding restores it.
- **The feed:** the person's own post, a followed person's followers-only post, and a followed club's post appear. A stranger's post and a muted club's own post do not (Q-48). A club account's feed shows its club's posts.
- **Stories:**
  - Media in moderation is shown only to the author; once approved, followers see it and others do not, and its media URL follows the same rule.
  - Media cannot be used twice, and a story still in moderation cannot be reported by a follower (404).
  - When expired, a story disappears, its media 404s, and the purge deletes the story and its media.
  - Only the author deletes a story.
- **Video upload:** a real MP4 upload through the presigned URL, carrying a location atom, a location key and XMP, is stored without the location, at the same size, with its media data intact and a 3 s duration.
- **Memberships:**
  - Open mode joins at once; a second request gets 409, and club accounts get 403.
  - Approval mode queues the request and notifies the owner. Approval notifies the person; a second approval gets 409.
  - Only the requester can withdraw; a rejection works.
  - Members and moderators can list members, others get 403. A member can leave, a moderator can remove, and removing again gets 404.
  - A member who left rejoins at once, but a removed member is `pending` again (Q-46).
  - Paging the members with someone blocked in the middle neither repeats nor skips.
- **Community reports:**
  - A community post goes to the club as `open`. A personal post, and one written by the club itself, go to the admins as `escalated`. Reporting your own post gets 422.
  - The admins' queue leaves out the club's open reports. The club's queue never shows the reporter, and non-moderators get 403.
  - `hide` hides the post and actions both reports about it; a second resolution gets 409.
  - An escalated comment report enters the admin queue and can no longer be resolved by the club. Admins remove it, and its author is notified.
- **Anonymization:** personal posts, comments, likes and memberships are deleted; a post made as a club by a manager who was later deleted stays public.

## 2026-12-24: M13 (administration), built ahead of M9 to M12

Committed on `feat/backend-foundation` after M8 (`9430fe3`). Nothing is pushed: the repository has no remote.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks. Lint has 4 warnings, all in code from before M5. |
| `pnpm test` (unit) | ✅ 216: validation 164 (examples of the new contracts included), api-client 4, API 48 |
| `pnpm test:int` | ✅ 64 |
| `pnpm test:e2e` | ✅ 236: 14 new administration tests, listed below |
| Contract | ✅ 144 operations, each matching FEATURE_ENDPOINT_MATRIX exactly: 17 new `admin.*` operations (27 in all); `admin.listCampaigns` waits for M11. Generation is deterministic; `openapi:check` runs after the commit. |
| Migrations | ✅ `0012` (four notification types, message removal columns) generated; a further `drizzle-kit generate` finds no changes. Applied to the development database. |
| Rebuilt image, fresh database | ✅ Rebuilt after the review fixes: 13 migrations; ready with jobs on; the dashboard, report queue and a suspension answer 401 anonymously; no error logged; exit code 0. The temporary database was dropped. |
| Mutation checks | ✅ Each run alone: dropping `message.removed`, the media check for suspended owners, or the handling of already-suspended authors makes the matching tests fail (1, 2 and 1 tests). Dropping the refusal to suspend admins fails its test too, and then cascades, because the suite's admin suspends itself. |

**M13 end-to-end cases:**

- **Access:** every new admin route gets 401 anonymously and 403 for explorer and club accounts.
- **Users:**
  - Search by name or email part, filters, and escaped wildcards.
  - The full view shows contact details and is audit-logged with the request id.
  - Suspension: a reason is required (400). Live connections get `session.revoked` (`suspended`), the existing token gets 401 and sign-in is refused. The profile and avatar get 404 for others, the conversation becomes read-only, and an email with the reason is sent. A second suspension gets 409.
  - Restore brings everything back; restoring again gets 409. Both are audit-logged with the reason.
  - Admins, the caller included, get 403 `CANNOT_SUSPEND_ADMIN`, with no audit row. An unknown user gets 404.
  - An account that had asked for deletion is restored to `pending_deletion`.
- **Clubs:**
  - Suspension hides the club (staff still see it) and its logo, refuses new bookings, keeps an approved booking, and notifies the owner and a manager with the reason. A second suspension gets 409.
  - Restore brings it back and notifies the staff.
  - The list finds the club by name.
- **Activities:**
  - Unpublishing locks the activity: the club gets 422 `ACTIVITY_LOCKED_BY_ADMIN` and staff are notified.
  - Unpublishing again gets 409, and the `unpublishedByAdmin` filter finds it.
- **Reports:**
  - The queue, the view and a dismissal with its note. Dismissing again gets 409, and the reporter can report the same person again.
  - **Removing a message:** the admin sees its text, and the view is audit-logged; a non-admin gets 403. Both participants then see `removed: true` with an empty body. The author is notified with the reason and never the reporter. The message can no longer be reported, and a second action gets 409.
  - **Removing media** with `suspendAuthor`: the media is deleted, both reports on it are actioned, and the owner is suspended (recorded in the audit).
  - A reported user is suspended, and a reported activity is unpublished and locked.
- **Removal edge cases:**
  - A repeat offender already suspended by an earlier removal still has the second message removed, recorded as `alreadySuspended`. A user reported after their suspension can be actioned.
  - A removal refused after its first writes (suspending an admin who owns the media) leaves the media `approved`, the report `escalated`, and no audit row or notification.
- **Realtime:** the author's live connection receives `message.removed`, and the removal logs no extra view of the message.
- **Order dependency:** the dashboard and audit-log tests read state left by earlier tests in the file (suspended users, suspension audits).
- **Dashboard and statistics:** explorer totals match the database, and admins are not counted. Two daily rows show today's sign-ups, messages and reports. `from` after `to`, and ranges over 366 days, get 400.
- **Audit log:** filtered by action, newest first, paged one at a time without gaps or repeats; a range in the future is empty.

## 2026-12-24: M8 (messaging, realtime gateway, broadcasts)

Committed on `feat/backend-foundation` after M7 (`9c397da`). Nothing is pushed: the repository has no remote.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks. Lint has 4 warnings, all in code from before M5. |
| `pnpm test` (unit) | ✅ 198: validation 146 (examples of the new contracts included), api-client 4, API 48 |
| `pnpm test:int` | ✅ 64 |
| `pnpm test:e2e` | ✅ 222: 15 new messaging and 17 new realtime tests, listed below |
| Contract | ✅ 127 operations, each matching FEATURE_ENDPOINT_MATRIX exactly: all 10 planned `messaging.*` operations. Generation is deterministic; `openapi:check` runs after the commit. |
| Migrations | ✅ `0011` (conversations, participants, messages, broadcasts) generated; a further `drizzle-kit generate` finds no changes. Applied to the development database. |
| Rebuilt image, fresh database | ✅ Rebuilt after the review fixes: 12 migrations; ready with jobs on; conversations, broadcasts and reports 401 anonymously; an anonymous Socket.IO handshake refused with `UNAUTHORIZED` over WebSocket and long-polling; no error logged; exit code 0. The temporary database was dropped. |
| Mutation checks | ✅ Removing the eviction on manager removal, the handshake's `Origin` check, or the read-indicator block check makes the matching tests fail (4 tests). The cookie handshake from a foreign origin was refused even without our check: the auth package refuses it too. |
| Bug found | The read-indicator test caught `NOT` applying to only half of the `visiblePerson` SQL fragment; fixed at the source (see DECISIONS, M8 notes). |

**M8 end-to-end cases, messaging (REST):**

- **Opening:**
  - Opening is idempotent from either side, and an empty conversation stays out of inboxes until its first message.
  - Messaging yourself gets 422, an unknown person 404, and giving both `userId` and `clubId` 400.
- **Sending:**
  - Sends are idempotent per `clientMessageId`, including 5 concurrent retries, which yield one message.
  - Reusing the id for other text gets 422 `CLIENT_MESSAGE_ID_REUSED`. Blank and 4001-character bodies get 400. HTML is stored as text.
- **History and read state:**
  - History pages newest first without gaps or repeats.
  - Reading never moves backwards. The other side sees the read position, and an unknown message gets 404.
- **Notifications:**
  - One unread `message.received` per conversation (Q-36). It never contains the text (a phone number in the message is absent from the notification).
  - Reading the conversation marks it read, and the next message notifies again.
  - A muted conversation gets no notification but still counts unread.
- **Privacy:** a third person gets 404 on every conversation route, and anonymous callers get 401.
- **Club inboxes:**
  - The owner and a manager with `messaging` share the inbox and the unread counts. A manager without it gets 403, and another club's owner 403 or 404.
  - A club account without `asClubId` gets 403.
  - Staff with `messaging` are notified; others are not.
  - Replies show the club and never the staff member's id. Read state is the club's.
- **Q-35:** a club opening a conversation with a stranger gets 403 `CANNOT_MESSAGE`, while followers and bookers are allowed.
- **Blocks:**
  - Either side sending gets 403 `CANNOT_MESSAGE`, and opening a new conversation gets 404.
  - The thread shows `person: null` and `canSend: false`, and its history stays readable. Unblocking lets messages through again.
  - Blocking the person behind a club leaves the club inbox working (Q-34).
- **Sends racing a block** (20 rounds): each send either lands or gets 403, never a 5xx, and every later send gets 403.
- **Broadcasts:**
  - Only approved participants receive one, across the activity's sessions; pending bookings are left out.
  - An existing conversation is reused. A muted recipient gets the message without a notification.
  - The club's own copies are not unread for the club.
  - An `Idempotency-Key` replay returns the same receipt. Session scope reaches one recipient.
  - A manager without `messaging` gets 403, an unknown session 404, and a cancelled session 409.
- **Rate limits:** the third message in a minute gets 429 with `Retry-After`, per account. The second broadcast in an hour gets 429.
- **Message reports:** a blocked victim reports the sender's message, `escalated` with no club. The sender gets 422, an outsider and an unknown id 404. In a club conversation, staff report the explorer's message and the explorer the club's, while reporting your own side's gets 422.
- **Suspended club:** it reads its inbox with `canSend: false`. Sending from either side, starting a conversation and broadcasting all get 403 `CANNOT_MESSAGE`. Once reinstated, it sends again.
- **Anonymization:** messages stay with the sender's id, the person shows as unavailable, and the thread is read-only. Messaging during the grace period gets 403.

**M8 end-to-end cases, realtime (`socket.io-client` against the app on a random port):**

- **Handshake:**
  - A token connects, `ping` is acknowledged, and `unread.counts` arrives on connect.
  - Missing or invalid credentials, and a foreign `Origin`, get `UNAUTHORIZED` over WebSocket and long-polling.
  - The web cookie connects from the trusted origin only.
  - A suspended account is refused. A deletion request revokes the socket, and the account is refused afterwards.
- **Delivery:**
  - `message.created` reaches both of the sender's devices and the recipient, never a third user. It is followed by `conversation.updated` and `unread.counts`, and reading sends `conversation.read` to the other person.
  - A club inbox reaches the owner and the manager with `messaging`, never a manager without it or another club's owner.
  - Losing `messaging` stops delivery at once, getting it back restores it, and removal stops it again (BR-CLB-4).
  - The explorer receives the club's reply naming the club only.
  - After a block, nothing is delivered, read indicators included.
  - `notification.created` and the new count arrive after the outbox relay runs.
- **Limits:**
  - An unknown event gets `UNKNOWN_EVENT` and a malformed `ping` `INVALID_PAYLOAD`. After 5 refusals the server disconnects the socket.
  - The 21st `ping` in 10 s gets `RATE_LIMITED`, and a 20 KB payload closes the connection.
- **Revocation:**
  - Logging out one native session revokes only its socket (`logout`), and revoking the web session only that socket (`revoked`).
  - A password change revokes the other sessions' sockets (`password_changed`) and keeps the caller's.
  - A 2-second access token is disconnected with `token_expired`.

## 2026-12-24: M7 (social graph, blocks, reports)

Uncommitted on `feat/backend-foundation`; M6 is committed (`b2d70e4`). Nothing is pushed: the repository has no remote.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks. Lint has 4 warnings, all in code from before M5. |
| `pnpm test` (unit) | ✅ 186: validation 134 (examples of the new contracts included), api-client 4, API 48 |
| `pnpm test:int` | ✅ 64 |
| `pnpm test:e2e` | ✅ 190 (11 new in M7), listed below |
| Contract | ✅ 117 operations, each matching FEATURE_ENDPOINT_MATRIX exactly: all 16 planned M7 operations. Generation is deterministic; `openapi:check` runs after the commit. |
| Migrations | ✅ `0010` (follows, club follows, blocks, reports, profile search vector) generated; a further `drizzle-kit generate` finds no changes. Applied to the development database. |
| Rebuilt image, fresh database | ✅ 11 migrations; ready with jobs on; people search and reports 401 anonymously; no error logged; exit code 0. The temporary database was dropped. |

**M7 end-to-end cases:**

- **People search:**
  - It finds explorers by display-name and username words, including `zelda.climbs` split into words.
  - It finds nothing by city, phone or the email's local part, and never returns club accounts.
  - Query syntax is harmless, and suspended accounts disappear from search and profiles.
- **Profiles:**
  - Public fields and counts (follower 2, following 1) with the relationship.
  - The raw response contains no city, phone, date of birth or email.
  - Viewing yourself sets `self`.
- **Follows:**
  - Following is idempotent; following yourself gets 422.
  - A club account trying to follow gets 403. Following a club account, or an unknown id, gets 404.
  - Unfollowing is idempotent.
- **Lists:** followers newest first, following with `type`, friends, and mutual connections.
- **Club follows:**
  - Following is idempotent and keeps an existing mute; muting without a follow gets 409.
  - Club accounts get 403, and an unknown or suspended club gets 404.
  - `muted` appears only on your own list.
  - Club followers are visible to the owner; a manager without `analytics.view`, and an explorer, get 403.
- **Recommendations:** soonest first without follows; a followed club's later activity ranks first; muting it restores the order.
- **A blocked pair, both directions:**
  - The profile, follow, followers, following and mutual connections all get 404, and search excludes them.
  - A third person's follower list leaves them out, and counts match what each viewer can see (1 for the victim, 2 for a stranger).
  - The avatar gets 404 between them and stays visible to others.
  - Blocking is idempotent, blocking back answers the same, and unblocking does not restore follows.
  - Blocking yourself gets 422 and an unknown user 404. A club account can be blocked; an admin cannot (404).
- **Follow racing block:** in 20 rounds, no follow survives across a block. **Confirmed to fail 3 runs out of 3 without the pair lock.**
- **Reports:**
  - A report filed after blocking the person is accepted, as `escalated`.
  - A duplicate gets 409, reporting yourself 422, and an unknown user or a not-yet-built post type 404.
  - `other` without details gets 400, as does an unknown reason.
  - A blocked user's avatar can be reported.
  - A club and its published activity can be reported, a draft cannot (404), and no report carries a `club_id`.
  - Anonymous callers get 401, and the rate limit gives 429 at a limit of 1.
- **Pagination of the new cursors** (one item per page): people search over three people with the same name, friends, followers, and followed clubs. Every one is complete, with no repeats.
- **Club followers and blocks:** a follower who blocked the owner's account is missing from the owner's list and present in another manager's list.
- **Anonymization:** follows (both ways), club follows and blocks (both ways) are deleted; the reports by and about the user are kept.

**Not run:** GitHub Actions (no remote), `openapi:check` (needs the commit).

## 2026-12-24: M6 (notifications, push, reminders, announcements)

Uncommitted on `feat/backend-foundation`; M5 is committed (`07ebed1`). Nothing is pushed: the repository has no remote.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks on the final tree. Lint has 4 warnings, all in code from before M5. |
| `pnpm test` (unit) | ✅ 175: validation 123, api-client 4, API 48 (Expo-token redaction, the new production rules, request batching) |
| `pnpm test:int` | ✅ 64: `@nestjs/outbox`'s store and inbox contracts (27 cases, concurrency included) against our migrated schema through `fromDrizzle`, plus the earlier 37 |
| `pnpm test:e2e` | ✅ 179 (16 new in M6), listed below; the booking suites, concurrency proof included, still pass with notifications written inside the seat transactions |
| Contract | ✅ 101 operations, each matching FEATURE_ENDPOINT_MATRIX exactly (the 6 `notifications.*` operations and `attendance.sendAnnouncement`). The OpenAPI export runs without a database (`OUTBOX_DRIVER=memory`). Generation is deterministic; `openapi:check` runs after the commit. |
| Migrations | ✅ `0007` (notifications, push devices, announcements, keys) and `0009` (`notifications.pushed_at`) generated; `0008_outbox` is a custom migration from `PostgresOutboxStore.migrationSql`; a further `drizzle-kit generate` finds no changes. |
| Rebuilt image, fresh database | ✅ Rebuilt after the review fixes: 10 migrations, outbox schema version 1. Ready with `JOBS_ENABLED=true` (the relay and sweeps running), notification routes 401 anonymously, no error logged, exit code 0. The temporary database was dropped. |
| Development database | ✅ `0007` to `0009` applied. |

**M6 end-to-end cases:**

- **Booking notifications:**
  - A request reaches the owner and the manager with `bookings.manage`. A manager without that permission gets nothing, and neither does the explorer.
  - An approval reaches the explorer only, never the approving manager.
  - The push carries the notification id and entity ids. No push, title, body or data anywhere contains the explorer's phone number or an email address.
  - A second relay run claims nothing.
- **A rolled-back booking** (`BOOKING_EXISTS`) leaves the notification and outbox counts unchanged.
- **Cancellations:** an explorer's cancellation goes to the staff; a club's cancellation goes to the explorer.
- **Waitlist offers:** an automatic offer after a cancellation, the hand-over after a decline, and a manual staff offer each notify exactly the person offered.
- **Sessions:**
  - A capacity change notifies no one, and a new start time notifies the bookers.
  - A cancellation sends one `session.cancelled` to each booker and waiting person, with no extra `booking.cancelled`.
- **Reminders:**
  - Three concurrent sweeps send one 24 h reminder.
  - A booking approved inside the window gets none.
  - At 90 minutes before the start the 2 h reminder follows, once.
  - A reminder queued before the session was cancelled is not pushed.
- **The API:**
  - Pages come with the unread count; the unread filter works.
  - Mark-read is idempotent and keeps the first read time.
  - Mark-all-read and dismiss work; another user's notification gets 404.
- **Push devices:**
  - Tokens are never returned, and registering a token again moves it to the new account.
  - A bad token gets 400, and another user's device gets 404.
  - `DeviceNotRegistered` disables the device and later pushes skip it; registering again enables it.
- **Announcements:**
  - Approved participants get the text and pending bookings do not; `recipientCount` is 1.
  - Staff without `bookings.manage` get 403, and so does an explorer. Over 500 characters gets 400, an unknown session 404, and a cancelled session 409.
- **Earlier milestones:** a verification approval reaches the club owner, and a rejected avatar reaches its owner. The admin is never notified of their own decisions.
- **Anonymization:** the deleted user's notifications and devices are gone, and the club heard about the freed seat.
- **Expo transport against a local stand-in for Expo:**
  - 503, then 429, are retried; then it delivers.
  - The bearer token and JSON content type are sent.
  - Both devices are in the batch, and only the one whose ticket says `DeviceNotRegistered` is disabled.
  - A 400 is dead-lettered without retry, and the disabled device is skipped.
  - Dead letters hold no tokens, text or contact data.
- **Retries never re-send accepted pushes:** 60 recipients with 2 devices each give 120 messages, sent as two requests. Expo answers 200, then 503, then 200, and every device receives exactly one push; no request exceeds 100 messages. **Confirmed to fail against the previous code** (4 requests, duplicates).
- **Appeals and club media:** an approved appeal notifies the owner. An activity cover's decision reaches the manager with `activities.manage`, not the one with only `club.profile`.
- **Pending deletion:** the restricted session can unregister a device (204) and still cannot list notifications (403).
- **Moved sessions and housekeeping:** a session moved after its reminder gets one more. Housekeeping deletes a 40-day-old reminder key and prunes week-old inbox records.
- **Announcement rate limit:** with a limit of 1, the second announcement gets 429 `RATE_LIMITED`.
- **Jobs:** `activity-reminders` is registered only with `JOBS_ENABLED=true`.

**Found and fixed during M6:**

- The outbox store checked its schema in `onModuleInit`, so the API no longer started with the database down. The readiness e2e test caught it. The check now runs in the background, and the store retries on first use.
- A test expectation assumed pushes queued before a device was registered would never be sent. They are sent, as intended, once a device exists.
- **Found in review:** a 429 or 5xx on a later Expo request made the retry re-send the requests already accepted. Each request is now its own unit (`pushed_at`, requests cut at notification boundaries, at most 10 devices per recipient).
- **Found in review:** the background schema check had also hidden a missed migration. A schema error now stops the boot; only an unreachable database is tolerated.
- **Found in review:** a device could not be unregistered during the deletion grace period. Unregistering is now allowed.
- **Found in review:** two tables grew without bound, the outbox inbox and reminder keys. Housekeeping now prunes both.
- **Found in review:** activity cover decisions went to `club.profile` holders. They now go to holders of the governing permission.
- The housekeeping test caught an injection mistake: an optional parameter typed with a union emits `Object` as its metadata, so the store was never injected. It now uses an explicit `@Inject`.

**Not run:** GitHub Actions (no remote), `openapi:check` (needs the commit). Nothing was sent to the real Expo service, and push receipts are not polled (DECISIONS, M6 notes).

## 2026-12-24: M5 (bookings, waitlists, attendance)

Uncommitted on `feat/backend-foundation`; M4 is committed (`815422e`). Nothing is pushed: the repository has no remote.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks on the final tree. Lint has 4 warnings, all in code from before M5. |
| `pnpm test` (unit) | ✅ 165: validation 116 (examples of the new contracts included), api-client 4, API 45 (calendar escaping and folding, ticket codes) |
| `pnpm test:int` | ✅ 37: `@nestjs/idempotency`'s store contract (20 cases, concurrency included, 16 racing callers per case on a real pool) against the PostgreSQL store, plus the earlier 17 |
| `pnpm test:e2e` | ✅ 163 (32 new in M5), listed below. Every booking test ends with the reconciliation query. |
| Contract | ✅ 94 operations, each matching FEATURE_ENDPOINT_MATRIX exactly: 19 of the 20 planned M5 operations. `attendance.sendAnnouncement` moved to M6. `Idempotency-Key` is documented on `bookings.create` and `media.initiateUpload`. Generation is deterministic; `openapi:check` runs after the commit. |
| Seed, fresh database | ✅ Migrated and seeded twice: one approved booking with a ticket, two `booking_events`, every session's count matching its held seats; the second run changed nothing. The temporary database was dropped. |
| Rebuilt image, fresh database | ✅ Migrated through `0006` (27 tables). Ready; booking and my-bookings routes 401 anonymously; search 200; the CORS preflight allows `Idempotency-Key`; exit code 0. The temporary database was dropped. |
| Development database | ✅ `0006` applied. Its activity was seeded in M4, so the seeded booking is not added there (the seed is additive). |

**Concurrency proof (DATABASE_DESIGN §8), through HTTP against PostgreSQL:**

1. 50 explorers race for 10 seats: exactly 10 × 201 and 40 × 409 `SESSION_FULL`; `reserved_count = 10`.
2. 20 duplicate requests from one explorer: 1 × 201 and 19 × 409 `BOOKING_EXISTS`.
3. 20 rounds of cancellations racing new bookings: the invariant holds after every round, and `reserved_count` equals the active holders.
4. Three cancellations racing with five people waiting: exactly the three oldest entries hold offers, `reserved_count = 3`.
5. 10 rounds of a capacity cut racing 10 bookings: no 5xx, the cut either succeeds or gets `CAPACITY_BELOW_RESERVED`, and the accepted bookings equal `reserved_count ≤ capacity`.
6. **An offer landing while the same explorer's booking waits on its seat claim** (interleaving forced: another connection holds the session lock): 409 `WAITLIST_OFFER_PENDING`, one seat held. **Confirmed to fail against the previous code** (201, two seats).

**M5 end-to-end cases:**

- **Authorization sweep:** 7 booking routes × 7 roles: anonymous, the explorer, another explorer, another club's owner, a manager without `bookings.manage`, a manager with it, and the owner. A fresh booking is made for every call. Strangers get 404, staff without the permission get 403, and the wrong side of the booking gets 403. The 4 session- and club-scoped staff routes match too, and only explorers book, join waitlists and list their own.
- **Lifecycle:**
  - A pending booking holds a seat, and a duplicate gets `BOOKING_EXISTS`.
  - Staff see no phone while pending. Approval issues a 26-character base32 ticket and reveals the phone; double approval and rejecting an approved booking get 409.
  - The phone disappears after 7 days.
  - The explorer cannot cancel after the start.
  - The history records who did what.
  - Staff must give a reason to cancel; rebooking after a cancellation works.
- **Not bookable:** a session that has started, been cancelled, or whose club is unverified gets 422 `SESSION_NOT_BOOKABLE`. An unpublished activity's session gets 404.
- **Lists:** the explorer's (newest, upcoming, past) and the club queue with filters and pages without repeats. The sweep expires a past pending booking.
- **Calendar files:** `text/calendar`, UTC, one VEVENT even when the title contains a newline and `BEGIN:VEVENT`, escaped `,` and `;`, lines of at most 75 octets, and no phone or email.
- **Waitlists:**
  - Join rules: `BOOKING_EXISTS`, `WAITLIST_ENTRY_EXISTS`, `SESSION_NOT_FULL`.
  - Positions are first in, first out, and a cancellation offers the seat to the first in line (deadline within 12 h).
  - Booking directly while holding an offer gets `WAITLIST_OFFER_PENDING`.
  - Accepting gives a pending booking, and a rejection offers the seat to the next in line. Declining with nobody waiting returns the seat to the pool.
  - Leave gives `left`, removal gives `removed`.
- **Expiry and capacity:**
  - An expired offer is refused on accept (`OFFER_EXPIRED`) and passes on at once; the sweep passes on another.
  - Raising capacity offers the new seat to the queue first, and the remaining seat stays open.
- **Unbookable sessions and late seats:**
  - A seat freed while the club is unverified returns to the pool; staff can then offer it by hand.
  - Accepting after the activity was unpublished gets 422 and releases the seat.
  - A seat freed within 2 hours of the start is not offered (Q-28).
- **Cascades:**
  - Cancelling a session cancels its bookings with the club's reason, expires the waitlist, and sets the count to 0; the explorer still sees the booking.
  - The explorer still sees bookings on an unpublished activity.
  - Approving after the start fails before any sweep runs.
  - The sweep expires pending bookings and waitlists and completes ended sessions.
  - A series edit keeps a session with booking history; under the restrict constraint, deleting it would have been a 500.
- **Anonymization:** future bookings are cancelled by the system and their seat offered to the next in line, waiting entries are closed as `left`, and past bookings stay as "Deleted user".
- **Attendance:**
  - Participants are approved bookings only. Manual records work; `late` gets 400.
  - Ticket check-in works with a lower-case code. A second check-in reports `alreadyCheckedIn`.
  - A wrong ticket, or another session's ticket, gets `TICKET_NOT_VALID`.
  - The window is closed 8 days after the end and 3 hours before the start.
- **Idempotency:**
  - A replay returns the same booking with `Idempotent-Replayed: true`, and another body gets 422 `IDEMPOTENCY_KEY_REUSED`.
  - Another explorer with the same key gets their own booking.
  - A replayed error keeps `BOOKING_EXISTS` and its title, and an invalid key gets 400.
  - 8 concurrent requests with one key create one booking.
- **Recommendations** leave out what the explorer already booked.
- **`media.initiateUpload` with `Idempotency-Key`:** a retry returns the same media and the same upload URL with `Idempotent-Replayed: true`, and another body gets 422; one media row.
- **Jobs:** with `JOBS_ENABLED=true`, `account-deletion-sweep`, `media-sweep`, `series-horizon` and `bookings-sweep` are registered; with `false`, none of them.

**Found and fixed during M5:**

- The store contract failed on keys longer than a btree entry (`54000`). Rows are now keyed by the key's SHA-256.
- Replayed errors lost their code (a `ProblemException` exposed only its title). The response body is now the problem itself.
- The package's own rejections were mapped to generic codes.
- The calendar route's OpenAPI marked its error responses as `text/calendar`.
- An explorer acting on their own booking as staff got 404 instead of 403.
- Review found that an explorer waiting next to free seats could hold a booking and a staff offer at once, because the offer check ran before the seat claim. It now also runs under the claim's session lock (proof case 6).

**Not run:** GitHub Actions (no remote), `openapi:check` (needs the commit). No live push, email or SMTP: notifications arrive in M6.

## 2026-12-24: M4 (activities, sessions, series, discovery)

Uncommitted on `feat/backend-foundation`; M3 is committed (`42adba8`). Nothing is pushed: the repository has no remote.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks, all on the final tree. Lint has 4 warnings, all in code from before M4; the M4 warnings were fixed, and an unused constant in `media.service.ts` was removed. |
| `pnpm test` (unit) | ✅ 144: validation 99, api-client 4, API 41 (time-zone conversion and recurrence 8, search-term sanitizing 3) |
| `pnpm test:int` | ✅ 17 |
| `pnpm test:e2e` | ✅ 131 (33 new in M4), listed below |
| Contract | ✅ 75 operations, each matching FEATURE_ENDPOINT_MATRIX exactly (all 18 planned M4 operations). `openapi:generate` is deterministic (two runs give identical bytes). `openapi:check` compares with git, so it passes only once M4 is committed; it was not run. |
| Rebuilt image, fresh database | ✅ The image migrated an empty database through `0005` (22 tables). It booted with `NODE_ENV=development` (the dev `.env` is correctly refused in production mode) and was ready. A distance-sorted search and a club search answered 200, recommendations answered 401 anonymously, and an unknown activity 404. The container exited with code 0 and the temporary database was dropped. |
| Development database | ✅ `0005` applied. `db:seed` was run twice: the first run added the activity, its series and 26 sessions (Tue and Thu at 18:30 local time); the second run changed nothing. |

**M4 end-to-end cases:**

- **Authorization sweep:** 10 management routes × 8 roles: anonymous, explorer, another club's owner, a manager with no permissions, a manager with `club.profile` only, a manager with `activities.manage`, the owner, and a removed manager. Every route gets a fresh target. On published activities, non-managers get 403; on drafts and unpublished ones they get 404; anonymous callers get 401. Series edits follow the same rule. Drafts and their schedules are invisible to everyone but managers. Unknown activity, session, series and club ids get 404. Club activity lists show non-managers only published activities, even when they ask for drafts.
- **Publish gates, in order:**
  - An unverified club gets `CLUB_NOT_VERIFIED`, then without a subscription `SUBSCRIPTION_REQUIRED`.
  - Missing fields give `ACTIVITY_INCOMPLETE`, listing all three; without a session, `NO_UPCOMING_SESSION`.
  - Then it publishes, and publishing again gets 409.
  - Clearing required fields while published gets 422, and deleting a published activity gets 409.
  - Unpublishing hides it from the public. An admin lock blocks republishing (`ACTIVITY_LOCKED_BY_ADMIN`).
  - A draft whose venue was archived after it was chosen gets `INVALID_LOCATION`, not a misleading `NO_UPCOMING_SESSION`.
  - With only cancelled sessions left: `NO_UPCOMING_SESSION`.
- **References:**
  - Another club's location, or an archived one, gets `INVALID_LOCATION`.
  - An unknown category gets `UNKNOWN_CATEGORY`, and a non-cover media id `INVALID_ACTIVITY_MEDIA`.
  - Deleting a draft removes its sessions.
- **Sessions:**
  - Past starts get `SESSION_IN_PAST` and unknown zones `INVALID_TIMEZONE`. With no capacity given and no default, `ACTIVITY_INCOMPLETE`.
  - Capacity below the reserved seats gets `CAPACITY_BELOW_RESERVED`; equal to them is allowed.
  - Past and cancelled sessions are frozen (`SESSION_INVALID_STATE`).
  - The public schedule hides cancelled and past sessions; managers can look back and filter.
  - A capacity cut raced against seat reservations never leaves more seats reserved than capacity.
  - Keyset pages with identical start times show no repeats.
- **Series:**
  - Weekly on Tue and Thu: 24 to 27 sessions in 90 days, all at 18:30 Budapest time across a DST change.
  - The daily job, run concurrently and again a week later, creates no duplicates.
  - After a series edit (new time and capacity), the booked and the hand-moved sessions keep their times, every other session follows the new rule, and there is still one session per date.
  - Ending cancels the unbooked sessions, hand-edited ones included, and keeps the booked one; the job then generates nothing more. Ending or editing again gets 409.
  - 120 series without any capacity: the job visits each once, generates nothing and finishes. That would have been an endless loop before paging by id. *This was found in review and fixed; the test was not run against the old code, because it would hang.*
  - Rule validation: weekdays only for weekly series, no duplicates, `24:00` refused, at most one year. An unknown zone gets 422.
- **Discovery:**
  - The order is soonest first, and an unverified club's activity and drafts are excluded.
  - Prefix search across title and description works. **Fuzzing** with `&|!():*<->`, quotes, backslashes, SQL fragments and a NUL byte never gives a 500; operator-only input returns nothing.
  - Filters cover categories, free and not free, `priceMax` with currency, club, time window and free seats.
  - Invalid combinations get 400.
  - Near a point: the radius and distance sort are correct. An activity whose first session is in Debrecen but whose later session is in Budapest is found near Budapest, showing the Budapest session.
  - Exact pagination works for both sorts, and a cursor reused with other filters gets `INVALID_CURSOR`.
  - A suspended club's activities are hidden from the public and visible to its staff.
- **Recommendations:**
  - Anonymous callers get 401 and club accounts 403.
  - Without interests or a location, soonest first.
  - With a Music interest and a Budapest location, the Music activity ranks first, then the nearest and soonest one.
- **Club search:** prefix words, `verifiedOnly`, category (clubs with published activities in it), a point, fuzzing, and pagination without repeats.

**Found and fixed during M4:**

- The first version of recommendations sent `ORDER BY 0, 0` (read as column positions) when the explorer had neither interests nor a location. A test caught it.
- Review found three more problems, all fixed:
  - The daily job could loop forever on series without capacity; it now pages by id.
  - An activity edit racing a publish could clear required fields; the edit is now guarded on the status that was checked.
  - A failed publish because of an archived location or a retired category was reported as `NO_UPCOMING_SESSION`. It now names the real cause, and a re-read that finds everything in order reports the race as 409.
- BUSINESS_RULES says ending a series **cancels** sessions; the first version deleted them. Changed to follow the rule.

**Not run:** GitHub Actions (no remote), `openapi:check` (needs the commit). Real R2 and SMTP.

## 2026-12-24: M3 (clubs, staff, verification, subscriptions)

Uncommitted on `feat/backend-foundation`; M2 is committed (`2688c58`). Nothing is pushed: the repository has no remote.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks |
| `pnpm test` (unit) | ✅ 112: validation 78, api-client 4, API 30 (PDF sniffing and seed ids added) |
| `pnpm test:int` | ✅ 17 |
| `pnpm test:e2e` | ✅ 98 (31 new in M3, plus 1 for M2 code), listed below |
| Contract | ✅ 57 operations, each matching FEATURE_ENDPOINT_MATRIX exactly; every planned M3 operation is implemented. Every env variable is in `.env.example`. |
| Rebuilt image, fresh database | ✅ Migrations `0000` to `0004` applied (19 tables). The app was ready, an unknown club answered 404, and the container exited with code 0. The temporary database was dropped. |
| Development database | ✅ `0004` applied. `db:seed` was run twice: the first run added 2 clubs, the second changed nothing. |

**M3 end-to-end cases:**

- **Authorization sweep:** 14 club-scoped routes × 7 roles. The roles are anonymous, explorer, another club's owner, a manager with no permissions, a manager with every permission, the owner, and a removed manager. Every expected 200, 201, 401 and 403 matched on the first run. Unknown clubs answer 404 to everyone.
- **Registration:**
  - Explorers get 403.
  - Slugs are derived with diacritics removed (`cafe-elan-runners`), get a `-2` suffix on a clash, and an explicit clash gets 409.
  - Settings and an inactive subscription are created with the club.
- **Club logo:** a staff upload is visible to staff while pending, hidden from the public until approved, then public with a working link. Another club's media gets 422 `INVALID_CLUB_MEDIA`.
- **Locations:** create, update and archive. Invalid coordinates get 400. Another club's location id gets 404 under the caller's own club.
- **Invitations:**
  - The token never appears in responses, and duplicates get 409.
  - A wrong email gets 403; an explorer account gets 403.
  - **Three concurrent accepts of one token give exactly one 200** and two 422s.
  - Already-staff gets 409; bogus, revoked and expired tokens get 422; the list shows `revoked` and `expired`.
- **Team:**
  - A manager cannot remove another manager.
  - A manager who leaves loses access on the next request.
  - The owner cannot leave (409) and the owner's permissions cannot be edited (409).
  - The dashboard shows the subscription to the owner only.
- **Verification:**
  - A PDF document skips public moderation, and is hidden from managers, the public and even admins on `media.get`. HTML disguised as PDF is rejected.
  - The flow submit → admin queue → admin view (document link works) → request info → a manager answering gets 403, a stranger 404 → the owner answers → approve leads to `verified`.
  - Submitting again gets 409. The audit trail records viewed, needs_info, approved, with the request id.
  - Documents from another club get 422. **Three concurrent submits open exactly one request** (201, 409, 409).
- **Subscriptions:** only admins can set the status (the owner gets 403). The audit metadata records `{from, to, note}`. Verification is unaffected, the status filter works, and an unknown club gets 404.
- **Suspension:** a suspended club is 404 to the public, including its locations, and visible to its staff.
- **Q-24:**
  - A club owner's deletion request gets 409 `OWNS_CLUBS`.
  - An anonymized manager leaves the team, and their pending invitation from another club is revoked. The test caught that the invitation lookup used the already-anonymized email; it now uses the original address, captured while the row is claimed.

**Fixed in committed M2 code** (DECISIONS, M3 notes). Each fix has a test that was confirmed to fail against the previous code:

- **Parallel completes:** three parallel `complete` calls on one GPS JPEG, three rounds. Before the fix they gave `[200, 422, 200]`. Now every call gets 200, and the row ends `pending_moderation` with a stored object that has no marker and whose size equals `sizeBytes`.
- **Club media by club role:**
  - A manager uploads a logo, it is rejected, and the manager is removed. The manager then gets 404 for get, appeal and delete, while the owner can get it, appeal (201) and delete it (204), which clears the club logo.
  - Under the old uploader rule this test fails.
  - A sweep row on a pending club logo checks all seven roles: only staff with `club.profile` get 200; everyone else, anonymous included, gets 404.
- **Documents under review:** a document of an open verification request cannot be deleted (409).
- **Staging key:**

- An e2e test re-sends the original GPS-carrying bytes to the still-valid upload URL after completion; the stored object stays clean at the same length. **The test was confirmed to fail against the previous behaviour.**
- The orphan sweep deletes staging objects older than 2 hours.

**Not run:** GitHub Actions (no remote). Real R2 and SMTP.

## 2026-12-23: M2 (media and moderation)

The same environment, uncommitted on `feat/backend-foundation`; nothing is pushed, by your choice.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks |
| `pnpm test` (unit) | ✅ 73: validation 45, api-client 4, API 24. New: media inspection (PNG, JPEG, three WebP variants, MP4 duration found after a large `mdat`, mvhd v0 and v1, corrupt boxes, disguised HTML and SVG), and cursor signing (tampering, scope, key). |
| `pnpm test:int` | ✅ 17 |
| `pnpm test:e2e` | ✅ 65 (11 new in M2), listed below |
| Contract | ✅ 28 operations, each matching FEATURE_ENDPOINT_MATRIX exactly. Every env variable is in `.env.example`. |
| Rebuilt image, fresh database | ✅ Migrations `0000` to `0003` applied (11 tables). The app booted and was ready; the admin queue answered 401 anonymously; exit code 0. The temporary database was dropped. |
| Development database | ✅ Migration `0003` applied |

**M2 end-to-end cases** (real MinIO, real presigned PUTs):

- **Upload:**
  - Completing before uploading gets 422 `UPLOAD_NOT_FOUND`.
  - A real PNG validates with its dimensions, and completing again is idempotent.
  - The owner's link downloads the identical bytes. Other users and anonymous callers get 404; a bad bearer token on the optional-auth route gets 401. The object itself is not publicly readable (403 from storage).
- **Validation:**
  - HTML disguised as PNG gets 422 `MEDIA_VALIDATION_FAILED`, its object is deleted, and a second completion gets 409.
  - A stored size that differs from the declared size gets 422, and so does a 9000 px image.
  - Video declared for an avatar gets 422, as does 11 MB; a purpose not yet open gets 400; anonymous callers get 401.
- **Moderation:**
  - Non-admins get 403 on the queue and on decisions.
  - Approval makes the media visible to others, a second approval gets 409 `CASE_NOT_OPEN`, and the audit row carries the actor role and request id.
  - Reject → appeal → listed in the appeal queue → escalate (a second escalation gets 409) → final rejection → a second appeal gets 409. The audit trail records rejected, escalated, rejected.
- **Paging:** cursor pagination is oldest-first across two pages. A cursor replayed with a different filter gets 400 `INVALID_CURSOR`.
- **Avatars:**
  - The owner can set their own pending avatar, with a link.
  - Another user's media and an unknown id get 422 `INVALID_AVATAR`.
  - Deleting the media gets 404 for a non-owner and 204 for the owner, removes the object, and clears the avatar.
- **Sweeps:** a stale upload becomes `failed`; rejected media past the 30-day window is deleted with its object; anonymization deletes the account's media and objects.

**Real-file check of the inspector** (macOS system wallpaper converted with `sips` into the scratchpad; no personal files):

- **JPEG:** 6016×6016, 9.3 MB, with APP1 (EXIF), APP10, DQT and DRI segments before the start-of-frame marker. Detected as `image/jpeg` at 6016×6016, matching `sips`. An 800×800 resize also matched.
- **PNG:** 1200×1200, matching `sips`.
- **MOV:** the 96 MB system video `Golden Gate.mov` was detected as `video/quicktime` with a duration of 60,000 ms, found in **5 ranged reads**. `ffprobe` reports 60.000000 s.
- **WebP and MP4 (non-QuickTime) have fixture coverage only.** `sips` cannot write WebP, and no system MP4 was found.

**Found and fixed during M2:**

- Cursor positions used JS `Date`, which drops microseconds, so the page boundary repeated. Positions now carry exact database text and compare as `(created_at, id)` tuples.
- Calling `.meta()` on a paged schema registered a duplicate OpenAPI id. `paged()` now takes the metadata itself.
- Optional-auth routes advertised security without documenting a 401. The completeness test caught it, and the behaviour was verified (a bad token gets 401).
- The test fixtures file was moved out of `src/`, so it is not shipped.
- A unit spec imported `AppConfig` from the config module file, whose import runs `ConfigModule.forRoot()`. Env validation then rejected unhandled, which failed the forced test run even though every test passed. `AppConfig` now lives in its own side-effect-free file, re-exported from the module.
- **Approved media was visible to anyone, whatever its purpose.** That is correct for avatars, but it would have exposed verification documents (M3) and follower-only post media (M9). Visibility is now deny-by-default by purpose (`MediaService.canView`), with an e2e test: an approved row switched to `verification_document` gets 404 for others.

**Metadata stripping (Q-23), added 2026-12-24:**

- **Unit tests, 6:**
  - Orientation round-trips in both byte orders.
  - Each format loses every planted `SECRET` marker: EXIF/GPS IFD, XMP, MPF, IPTC, comments, a trailing secondary image, PNG text and `iTXt`, data after `IEND`, and WebP EXIF/XMP.
  - ICC profiles are kept, the JPEG scan data is byte-identical through EOI, PNG CRCs are valid with `eXIf` before `IDAT`, and the WebP RIFF size and flags are correct.
  - Upright or orientation-less images get no EXIF at all; clean files are untouched.
  - Truncated structures fail closed.
- **E2E, 1:** a JPEG and a PNG uploaded through MinIO come back as the owner's download without any marker, with orientation 6 kept, and `sizeBytes` equal to the stored length.
- **Real files:**
  - A `sips` JPEG with injected EXIF (GPS plus orientation 6), and a real PNG with injected `tEXt` and `eXIf`.
  - A real WebP from `cwebp -metadata all`, whose EXIF went from 85 bytes to the 26-byte orientation block, per `webpmux`.
  - Every original contained the marker, and no stripped file does. The stripped files decode (`sips` for JPEG and PNG, `dwebp` for WebP) at unchanged dimensions.
- A fixture fix along the way: the plain PNG fixture had no `IDAT`/`IEND`, which the fail-closed stripper rejected. It is now a complete PNG.

**Not run:** GitHub Actions (no remote). Real R2.

## 2026-12-23: M1 (categories and accounts)

The same environment as Phase 2, on branch `feat/backend-foundation`.

| Check | Result |
|---|---|
| `pnpm lint` / `typecheck` / `build` (forced) | ✅ 5 of 5, 8 of 8 and 5 of 5 tasks |
| `pnpm test` (unit) | ✅ 56: validation 36 (new contract examples included), api-client 4, API 16 (seed safety and the anonymized-email format included) |
| `pnpm test:int` | ✅ 17 (auth store contract suite) |
| `pnpm test:e2e` | ✅ 54 (16 new in M1), listed below |
| Contract | ✅ 18 operations in `openapi.json`. Each method, path and `operationId` matches FEATURE_ENDPOINT_MATRIX exactly. |
| Migrations on the development database | ✅ `0001` and `0002` applied, leaving 12 categories |
| `db:seed`, run twice | ✅ The first run created 5 accounts with interests; the second changed nothing. The printed dev password was redacted from the transcript and nobody has seen it; reset it as described in LOCAL_DEVELOPMENT.md. |
| Rebuilt image, fresh database, jobs enabled | ✅ The image's `node dist/database/migrate.js` applied migrations `0000` to `0002`, the custom catalogue SQL included, leaving 12 categories. The app booted with `JOBS_ENABLED` at its default (on): the scheduler initialized, readiness returned 200, `GET /v1/categories` returned 12, and the container exited with code 0 on stop. The temporary database was dropped. |

**M1 end-to-end cases:**

- **Categories:**
  - The catalogue is public, ordered, and has stable ids.
  - Inactive categories are hidden.
- **Profile:**
  - Private fields are visible only to the owner.
  - `PATCH` sets fields, `null` clears them, and omitted fields stay as they were.
  - Usernames are unique case-insensitively (409 on a clash).
  - Bad phone numbers, coordinates and usernames are refused, and so are attempts to change the date of birth or email, and empty updates.
- **Interests:**
  - Replacing the set is idempotent, and an empty list clears it.
  - Unknown categories get 422; duplicates and more than 20 get 400.
  - Club accounts get 403. This was the first real `@Can(Policy)` route.
- **Deletion:**
  - The request needs the password, ends the other sessions, and returns a 14-day schedule.
  - The account then reaches only its allow-listed routes, including after signing in again. `PATCH /me`, interests, a repeated deletion request and password change all get 403 `ACCOUNT_PENDING_DELETION`.
  - Cancelling is idempotent and restores the account.
  - Admin accounts cannot request their own deletion (403).
- **Anonymization:**
  - Only due accounts are anonymized: their PII, interests, tokens and families are cleared and sign-in stops working. An account that is pending but not yet due is untouched, and a second sweep does nothing.
  - **Four parallel sweeps over 150 due accounts anonymized each exactly once** (SKIP LOCKED).
  - The hourly sweep is registered only when `JOBS_ENABLED=true`.
- **Interests double submit:** four overlapping replaces from one user all succeed and leave one consistent set. The replace is now serialized by a row lock; I did not demonstrate that the test fails without it.

**Found and fixed during M1:**

- The pending-deletion check was first written as a global guard, which ran before authentication. The e2e test caught it, and the check moved into a global interceptor (DECISIONS, M1 notes).
- Anonymized emails used `@invalid`, which `z.email()` rejects, so any later response about a deleted user would have returned 500. They now use `@deleted.invalid`, and a unit test guards the format.
- Test truncation was emptying the migrated `categories` table. Reference tables are now excluded, and the test database's catalogue was restored with the idempotent migration SQL.

**Not run:** GitHub Actions. The branch is committed locally and has not been pushed.

## 2026-12-23: Phase 2 foundation (F0 to F5)

**Environment:**

- The same machine as the baseline.
- `hobbi-dev` compose: `postgres:17.12` on `127.0.0.1:5433` (test database `hobbi_test`) and MinIO on `127.0.0.1:9000` (bucket `hobbi-test`). The final run used Chainguard MinIO `RELEASE.2026-12-21`; see DECISIONS § F0 results.
- The changes are uncommitted on `main`.

| Check | Result |
|---|---|
| `pnpm install --frozen-lockfile` | ✅ The lockfile is consistent, and new packages passed the workspace supply-chain policy. |
| `pnpm lint --force` | ✅ 5 of 5 tasks: api (oxlint, type-aware), web, mobile (Expo ESLint, now configured per Q-20), and the packages. A deliberate floating promise was caught, which confirms the linter actually runs. |
| `pnpm typecheck --force` | ✅ 8 of 8 tasks |
| `pnpm build --force` | ✅ 5 of 5 tasks: api, web, `@hobbi/validation`, `@hobbi/types` and `@hobbi/api-client` |
| `pnpm test` (unit) | ✅ 42 tests. **API, 13:** env schema, redaction, pool config. **`@hobbi/validation`, 25:** age boundaries including 29 February, normalisation, refusing admin sign-up, plus a check that every one of the 21 published OpenAPI examples validates against its own schema. **`@hobbi/api-client`, 4:** base URL, bearer injection, problem errors, and the readiness 503 typed as component status. |
| `pnpm test:int` | ✅ 17 tests: the `@nestjs/authentication` store contract suite (`sessions`, `refreshTokens`, `emailTokens`, **with the concurrency cases**) against the real schema, foreign keys included |
| `pnpm test:e2e` | ✅ 38 tests. **Platform, 13:** health, version-neutral routes, request IDs, 404, 400 and 413 problem details, security headers, CORS allowlist, CSRF, Swagger, and readiness 503 with both dependencies down. **Auth, 19:** the cases below. **OpenAPI completeness, 6:** operationIds, tags, descriptions, error media types, security, and an example on every request body and success response. |
| `pnpm openapi:generate` twice | ✅ Byte-identical output, so the pipeline is deterministic. `openapi:check` itself needs the generated files committed. |
| `docker build -f apps/api/Dockerfile .` | ✅ 520 MB image. Runs as `node`. Contains no `.env` and no sources. `@hobbi/validation` is bundled. |
| Image against a fresh database | ✅ `node dist/database/migrate.js` migrated an empty database. The app booted on `PORT=8080`, `/health/ready` returned 200, and the Docker HEALTHCHECK reported `healthy`. On SIGTERM, readiness failed, the app drained for 1 s and exited with code 0. The temporary database was dropped. |
| Built API (`node dist/main.js`) on the development database | ✅ `db:migrate` applied once, and a second run was a no-op. Native registration, session list, web login and forgot-password all behaved as specified. A grep of the JSON logs found no passwords, tokens or cookies. The smoke-test account was deleted. |
| Admin CLI against `hobbi_test` | ✅ Creates an admin with an scrypt hash. Refuses a duplicate email (case-insensitive) and a short password. |

**Auth end-to-end cases:**

- **Registration:**
  - Explorer (web cookie), and club (native tokens).
  - Under 18 is refused and nothing is stored.
  - Duplicate emails are refused case-insensitively.
  - Admin sign-up and unknown fields are refused.
- **Sign-in:**
  - A wrong password and an unknown email get identical answers.
  - Protected routes return 401 without credentials.
  - Browser requests from an untrusted origin get `CSRF_REJECTED`; the trusted origin passes.
- **Native tokens:** refresh rotates the token, and reusing an old one revokes the whole sign-in.
- **Session control:**
  - Revoking a native session cuts off its access token at once.
  - A user cannot revoke another user's session (404).
  - "Revoke others" keeps only the caller.
  - Logging out ends both web and native sessions.
- **Passwords:**
  - Changing the password requires the current one and ends every other sign-in.
  - Forgot/reset gives a uniform answer, and the link works once.
- **Suspension (BR-ACC-7):** existing sessions stop working and sign-in is refused.
- **Rate limits:** a 429 with `Retry-After` on sign-in, and a per-hour limit on reset requests.

**Production guard, observed:** the image started without `NODE_ENV=development` and pointed at local services refused to boot. It listed `MAIL_TRANSPORT`, `PASSWORD_RESET_URL` and `DATABASE_SSL` by name and printed no values. Started in development mode, the rebuilt image reported ready, accepted a native registration (201) and exited with code 0 on stop.

**Fixed after the final review:**

- The readiness 503 was documented as problem details but returns `HealthReadyResponse`. The contract now matches, and the completeness test lists that response as its one explicit exception.
- `auth.refreshToken` no longer shares the 10-per-minute credential limit.
- Health probes are exempt from rate limiting.
- Examples were added to every auth schema.
- The storage images were changed because the upstream images can no longer be pulled.

**Lockfile:** no direct dependency version changed in `apps/web`, `apps/mobile` or `apps/api`. The only side effect is that `debug`'s optional peer `supports-color` now resolves to 10.2.2 (pulled in by a new package) instead of 8.1.1, which changes only terminal-colour detection.

**Not run, or not applicable yet:**

- The GitHub Actions workflow: nothing is committed or pushed. The CI storage step (Chainguard images, `--network host`) was not reproduced locally, because Docker Desktop on macOS doesn't support host networking; the same images and `MC_HOST_*` invocation were verified through compose.
- The `openapi:check` drift gate, which needs a commit.
- The booking concurrency suite (M5).
- Web and mobile consumption of `@hobbi/api-client` (Phase 4).
- Browser checks of the `__Host-` cookie on `http://localhost` in Safari and Firefox. The package documents support; it was not tested in real browsers.
- Sentry, which is not integrated yet.
- Real R2 and a real SMTP provider: neither is configured.

## 2026-12-23: Phase 1 baseline (before any backend changes)

**Environment:**

- macOS (darwin, arm64)
- Node v24.18.0
- pnpm 11.25.0
- Docker compose project `hobbi-dev`: `postgres:17` (17.12) on `127.0.0.1:5433`
- Git: `main` at `14ab3c4`, clean

| Command | Result |
|---|---|
| `pnpm typecheck` | ✅ 3 of 3 passed (api, web, mobile). Turbo replayed cached results. |
| `pnpm build --force` | ✅ 2 of 2 passed (api, web). Mobile has no `build` script. |
| `pnpm lint --force` | ⚠️ Exit code 0, but **mobile has no ESLint configuration**. `expo lint` set ESLint up during the run: it installed `eslint` and `eslint-config-expo` into `apps/mobile/package.json` and `pnpm-lock.yaml`, and wrote `apps/mobile/eslint.config.js`. Those changes were **reverted** (`git checkout` on the two files, delete the config, then `pnpm install --frozen-lockfile`), so the scaffold is back to its committed state. api: oxlint reported 0 warnings and 0 errors. web: ESLint passed. Mobile's lint result is therefore **not a valid baseline** (see Q-20). |
| `pnpm --filter api test` | ✅ 1 file, 1 test passed (the sample `AppController` spec) |
| Database check (`psql` in the container) | ✅ Reachable. Databases: `postgres`, `hobbi`. `hobbi.public` has 0 tables. |

**Not run:**

- `pnpm --filter api test:e2e`. It covers only the sample `GET /` endpoint, which F1 will replace.
- `expo-doctor`, and any web or mobile runtime check. No client changes are planned for this phase.
- Docker image build. There is no Dockerfile yet.

## Planned test suites

These are defined in [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) and get recorded here as they run:

- Unit tests (Vitest): validators, policies, state machines, cursor signing, CSV escaping, redaction.
- PostgreSQL integration tests against `hobbi_test`: repositories, constraints, migrations, and the booking-capacity concurrency suite (DATABASE_DESIGN §8).
- E2E tests (Vitest and Supertest): each auth flow, the authorization sweep across every operation, and the module journeys.
- Realtime tests (`socket.io-client`): the cases in WEBSOCKET_EVENTS.md.
- Contract checks: `openapi:check` drift, the Swagger completeness test, and response-schema conformance.
- Delivery checks: Docker build and boot, health probes, graceful shutdown, and a secret-leak scan.
