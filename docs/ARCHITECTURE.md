# Architecture

Status: **Approved 2026-12-23; Phase 2 foundation implemented** (see the [roadmap status](IMPLEMENTATION_ROADMAP.md#status-2026-12-23)). Decisions it relies on are listed in [DECISIONS.md](DECISIONS.md).

## 1. Repository readiness audit (verified 2026-12-23)

| Area | Finding | Action |
|---|---|---|
| Workspace | pnpm 11.25.0, Turborepo 2, workspaces `apps/*` and `packages/*`. Tasks: `dev`, `build`, `lint`, `typecheck`, `test`. | Keep. Add the turbo task `openapi:check`. Make `test` depend on `^build`, which it already does. |
| Dependency policy | `pnpm-workspace.yaml` has `allowBuilds` (esbuild only), a minimum-release-age policy with an Expo exclude list, and `networkConcurrency: 2`. | Respect it. New dependencies must clear the release-age policy, and nothing is added to the exclude or `allowBuilds` lists. |
| TypeScript | The root has 7.1.2, api and mobile have 6.0.x, and web has 5.x. | Shared packages ship `dist` and `.d.ts` that TypeScript 5 can read (D-012). |
| API scaffold | Nest 12, ESM, Vitest 5, oxlint, `@nestjs/config`, `@nestjs/swagger@12.2`, class-validator, `drizzle-orm@0.45.4`, `pg`, `drizzle-kit`. These are already dependencies. | Reuse. |
| API config | `@nestjs/config` is installed but **not imported**, so `apps/api/.env` (`PORT`, `DATABASE_URL`) is never loaded. There is no environment validation. | Add `ConfigModule` with a Zod-validated environment schema. |
| API port | `main.ts` falls back to **3000**, which collides with web. The `dev` script sets `PORT=3002`. | Change the fallback to 3002, keep honouring `PORT`, bind `0.0.0.0` and enable shutdown hooks. |
| API sample | `AppController` and `AppService` return "Hello World!". The e2e test asserts `GET /` returns that. | Replace them with health endpoints and replace the e2e test in F1. |
| Monitoring | `ObserveModule` is wired in but unlinked, because no `OBSERVE_APP_KEY` is set. | Keep it unlinked (D-011). |
| `deploy` script | `api` has `"deploy": "nest deploy"` (the `@nestjs/mau` tooling). | Leave it alone. The hosted target is Railway with a Dockerfile, and this script is not used. |
| Shared packages | `@hobbi/{api-client,config,design-tokens,types,validation}` each contain only a bare `package.json`. Only `validation` depends on `zod@^4.6.7`. | Configure `validation`, `types`, `api-client` and `config`. Leave `design-tokens` untouched. |
| Database | The `hobbi-dev` compose project is running `postgres:17` (17.12) on `127.0.0.1:5433`. The `hobbi` database has **0 tables**. | Reuse it. Add a `hobbi_test` database in the same container, without touching volumes. |
| Missing | `docs/`, `.github/workflows/`, `apps/api/Dockerfile`, `apps/api/.env.example`, `drizzle.config.ts` and migrations do not exist yet. | Create them in Phase 2. |
| Mobile lint | `apps/mobile` has a `lint` script (`expo lint`) but no ESLint configuration. Running `pnpm lint` at the root therefore installs `eslint` and `eslint-config-expo` and writes `eslint.config.js`, which changes the lockfile. With `--frozen-lockfile` in CI, this would make the run fail or modify files. | Your decision (Q-20). Until then, CI lints with `--filter=!mobile`. |
| Git | Branch `main` is clean, with 2 commits. `.env` and `.env.*` are ignored, `!.env.example` is allowed, and `apps/api/.env` is ignored. | No change. |
| Baseline checks | `pnpm build --force` passes for api and web (mobile has no `build` script). `pnpm lint --force` passes for api and web. **Mobile has no ESLint configuration, and `expo lint` modifies the scaffold when it runs**; the changes were reverted (Q-20). `pnpm typecheck` passes. `pnpm --filter api test` passes 1 of 1. | Recorded in [TEST_RESULTS.md](TEST_RESULTS.md). |

### Minimal scaffold change plan

Only these existing files change. Everything else is a new file.

- `apps/api/src/main.ts`: the changes listed in the audit above.
- `apps/api/src/app.module.ts`: import the new modules. The Observe wiring stays.
- `apps/api/src/app.controller.ts` and `app.service.ts`: deleted. Health checks replace them.
- `apps/api/test/app.e2e-spec.ts`: replaced by a health e2e test.
- `apps/api/package.json`: new scripts and dependencies.
- `packages/{validation,types,api-client,config}/package.json`: add `exports`, `scripts` and build settings.
- `turbo.json`: add `openapi:check`, and declare the inputs and outputs for generated files.
- `docker-compose.yml`: optionally add a `minio` service under the `storage` profile (D-007, needs approval).

The `apps/web/**` and `apps/mobile/**` source and configuration are **not touched**. Phase 4 adds a `@hobbi/api-client` dependency to their `package.json` files only if you approve consumption wiring.

## 2. System context

```mermaid
flowchart LR
  subgraph Clients
    W[Next.js web<br/>apps/web :3000 / Vercel]
    M[Expo app<br/>apps/mobile :8081 / EAS]
  end
  subgraph API["NestJS API (apps/api :3002 / Railway)"]
    REST[/REST /v1/]
    WS[[Socket.IO /realtime]]
    JOBS[(Schedulers + outbox worker)]
  end
  PG[(PostgreSQL<br/>Docker :5433 / Neon)]
  R2[(Object storage<br/>MinIO / Cloudflare R2, private)]
  MAIL[Email provider - TBD Q-10]
  PUSH[Expo Push Service - Q-11]
  SENTRY[Sentry - optional]
  W -- "cookie session + CSRF" --> REST
  M -- "Bearer JWT + refresh" --> REST
  W & M -- "handshake auth" --> WS
  W & M -- "presigned PUT/GET" --> R2
  REST & JOBS --> PG
  REST --> R2
  JOBS --> MAIL & PUSH
  API -. errors .-> SENTRY
```

## 3. App and package boundaries

| Unit | May depend on | Must not |
|---|---|---|
| `apps/api` | `@hobbi/validation`, NestJS, Drizzle, `pg`, and server SDKs | Be imported by any client. |
| `apps/web`, `apps/mobile` | `@hobbi/api-client`, `@hobbi/types`, `@hobbi/validation`, `@hobbi/design-tokens` | Import `pg`, `drizzle-orm`, `@nestjs/*`, `apps/api/**`, or any server secret. |
| `@hobbi/validation` | `zod` only | Use Node built-ins or include server-only rules, such as authorization or database lookups. |
| `@hobbi/types` | Nothing at runtime. It holds types generated from `openapi.json`. | Be hand-edited. Its generated files carry a header saying so. |
| `@hobbi/api-client` | `@hobbi/types`, `openapi-fetch` | Use Node-only APIs. It takes a `fetch`, a base URL, and an optional token provider. |
| `@hobbi/config` | Nothing | Hold application settings. It holds only shared tooling configuration, such as the base `tsconfig`. |
| `@hobbi/design-tokens` | n/a | Be changed in this phase. |

**Contract pipeline (D-001):**

```text
@hobbi/validation (Zod)
  ├─► apps/api: validation pipe, response parsing, and Swagger
  │     └─► apps/api/openapi.json  (written by `pnpm --filter api openapi:export`)
  │           └─► @hobbi/types/src/openapi.ts  (openapi-typescript)
  │                 └─► @hobbi/api-client  (openapi-fetch + helpers)
  └─► clients: optional form validation reusing the same schemas
```

CI runs `pnpm openapi:check`. It regenerates the document and types, then fails if `git diff` is non-empty.

## 4. Backend module architecture

```text
apps/api/src/
├── main.ts                    # bootstrap: versioning, security headers, CORS, Swagger, shutdown hooks
├── app.module.ts
├── common/
│   ├── config/                # Zod env schema, typed ConfigService accessors
│   ├── http/                  # problem+json exception filter, request-id middleware, response serializer
│   ├── pagination/            # cursor encode/decode, page schema helpers
│   ├── auth/                  # @CurrentUser, session/token adapters around @nestjs/authentication
│   ├── authorization/         # shared policy helpers: club staff permission checks
│   ├── audit/                 # AuditLogService (append-only)
│   ├── idempotency/           # Drizzle store for @nestjs/idempotency
│   ├── outbox/                # outbox writer + worker
│   ├── logging/               # JSON logger config, redaction
│   └── swagger/               # document builder, decorators bundle (@ApiOperationDoc)
├── database/
│   ├── database.module.ts     # pg Pool + drizzle instance, lifecycle
│   ├── schema/                # Drizzle schema, one file per domain (see §5)
│   ├── seed/                  # dev-only seed (refuses NODE_ENV=production)
│   └── test-utils/            # migrate + truncate helpers for integration tests
├── infrastructure/
│   ├── storage/               # @nestjs/storage disk config, signed URL helpers, magic-byte sniffing
│   ├── mail/                  # @nestjs/mail transport (Q-10)
│   ├── push/                  # Expo push client (fetch), receipts
│   └── realtime/              # Socket.IO gateway, handshake auth, room service
└── modules/
    ├── auth/  accounts/  categories/  discovery/
    ├── clubs/  verification/  subscriptions/
    ├── activities/  bookings/  waitlists/  attendance/
    ├── social/  safety/  community/  messaging/  notifications/
    ├── reviews/  media/  campaigns/  analytics/  exports/
    ├── admin/  health/
```

**Inside each module:** `*.module.ts`, `*.controller.ts` (HTTP and Swagger only), `*.service.ts` (business rules and transactions), `*.repository.ts` (Drizzle queries that accept a `tx`), `*.policy.ts` (authorization abilities), and `*.spec.ts` / `*.int-spec.ts` (tests).

**Rules:**

- A module calls another module only through the other module's exported service. It never reads the other module's tables directly. Read-heavy analytics and admin queries are the exception, and are documented.
- Controllers never touch Drizzle.
- Services own transactions. A service that has to join a caller's transaction takes an optional `tx`.
- Side effects such as notifications, push, email and realtime fan-out go through the outbox, or through after-commit events, and never run inside a transaction.

**Module dependency order** (the build order in [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md)):

`health → auth/accounts/categories → media → clubs/verification/subscriptions → activities/discovery → bookings/waitlists/attendance → notifications → social/safety → messaging → community → reviews → campaigns → analytics/exports → admin`

## 5. Drizzle schema organization

`apps/api/src/database/schema/`:

| File | Tables |
|---|---|
| `enums.ts` | every `pgEnum` |
| `identity.ts` | `users`, `user_profiles`, `user_interests`, auth store tables, `password_reset_tokens` |
| `catalog.ts` | `categories` |
| `clubs.ts` | `clubs`, `club_settings`, `club_staff`, `club_manager_invitations`, `club_locations`, `club_subscriptions`, `club_verification_requests`, `club_verification_documents` |
| `activities.ts` | `activities`, `activity_series`, `activity_sessions` |
| `bookings.ts` | `bookings`, `booking_events`, `waitlist_entries`, `attendance_records`, `session_announcements` |
| `social.ts` | `user_follows`, `club_follows`, `user_blocks` |
| `community.ts` | `club_memberships`, `posts`, `post_media`, `post_likes`, `post_comments`, `stories` |
| `messaging.ts` | `conversations`, `conversation_participants`, `messages`, `message_broadcasts` |
| `notifications.ts` | `notifications`, `push_devices` |
| `reviews.ts` | `reviews`, `review_replies` |
| `media.ts` | `media`, `moderation_cases` |
| `safety.ts` | `reports` |
| `campaigns.ts` | `campaigns`, `campaign_deliveries` |
| `platform.ts` | `audit_logs`, `idempotency_keys` (the outbox lives in its own `outbox` schema, D-017) |
| `index.ts` | re-exports everything, plus relations |

`drizzle.config.ts` reads `MIGRATION_DATABASE_URL`. Migrations live in `apps/api/drizzle/`. Hand-written SQL for CHECK constraints, partial indexes and generated `tsvector` columns uses Drizzle's `check()`, `.where()` and `sql` helpers wherever they support it. Otherwise it goes in a reviewed custom migration.

## 6. Cross-cutting concerns

- **Configuration:** a Zod-validated environment, and the app fails fast when it starts. The full variable list goes in `.env.example` (names only).
- **Errors:** RFC 9457 `application/problem+json` with a stable `code` (see [API_STANDARDS.md](API_STANDARDS.md)).
- **Logging:** JSON lines with `requestId`, `userId` and `route`. Passwords, tokens, cookies, phone numbers, emails and document keys are redacted.
- **Security:** security headers, CORS restricted to an origin allowlist, CSRF on cookie sessions, throttling (with stricter limits on auth endpoints), request body size limits, and output parsed through Zod.
- **Shutdown:** `enableShutdownHooks`. On SIGTERM the API stops accepting work, drains the HTTP and Socket.IO connections, stops the schedulers, and then closes the pool.
- **Health:** `/health/live` checks the process only. `/health/ready` checks the database (`SELECT 1`) and storage (a HEAD request on the bucket), each with a timeout, and returns 503 when either fails.
