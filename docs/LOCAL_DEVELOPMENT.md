# Local Development

Verified on 2026-12-23 (macOS, Node 24.18.0, pnpm 11.25.0, Docker).

## 1. Services

| Component | How it runs | Port |
|---|---|---|
| Web (`apps/web`) | `pnpm --filter web dev` (Next.js 16) | 3000 |
| API (`apps/api`) | `pnpm --filter api dev` (watch mode) | 3002 |
| Mobile (`apps/mobile`) | `pnpm --filter mobile dev` (Expo SDK 58, Metro) | 8081 |
| PostgreSQL | `docker compose up -d` (project `hobbi-dev`, `postgres:17`) | `127.0.0.1:5433` → 5432 |
| Object storage | `docker compose --profile storage up -d` (Chainguard MinIO, opt-in) | `127.0.0.1:9000` (S3 API), `127.0.0.1:9001` (console) |

The compose file uses **development-only** credentials. The storage profile also runs `minio-init`, which creates the private buckets `hobbi-dev` and `hobbi-test`; it is idempotent.

**Never** run `docker compose down -v` or delete volumes; that destroys the development data. To stop services, use `docker compose stop`.

## 2. First-time setup

```bash
pnpm install
docker compose up -d                       # PostgreSQL
docker compose --profile storage up -d     # MinIO + buckets
cp apps/api/.env.example apps/api/.env     # then fill in the placeholders, see §3
pnpm --filter api build
pnpm --filter api db:migrate               # applies apps/api/drizzle/* to the hobbi database
pnpm --filter api admin:create --email you@example.com   # optional; prompts for a password
pnpm --filter api dev                      # http://localhost:3002/docs
```

## 3. API environment (`apps/api/.env`)

- `apps/api/.env.example` lists every variable, with comments and safe placeholders. The schema in `apps/api/src/common/config/env.ts` validates them at startup; an invalid or missing value stops the API, and the error names the variable without printing its value.
- **Local values:**
  - `DATABASE_URL` points at `127.0.0.1:5433/hobbi`; the credentials are in `docker-compose.yml`.
  - `STORAGE_*` point at MinIO: `http://127.0.0.1:9000`, bucket `hobbi-dev`, the compose credentials, region `us-east-1`.
  - `AUTH_JWT_SECRET` needs any random value of at least 32 characters, e.g. `openssl rand -base64 48`.
- An API running inside a container on the compose network would use host `postgres`, port 5432 instead.
- **Mail** is printed, not sent (`MAIL_TRANSPORT=log`). Set `LOG_LEVEL=debug` to see message bodies, including password-reset links.
- **Browser sign-in** from `http://localhost:3000` works because that origin is in `CORS_ORIGINS`. Browsers accept the `Secure` `__Host-sid` cookie from `http://localhost`. On another plain-HTTP host, set `AUTH_COOKIE_SECURE=false` (development only; the cookie is then named `sid`).

## 4. Commands

Run these from the repository root.

| Command | What it does |
|---|---|
| `pnpm dev` / `build` / `lint` / `typecheck` | Turbo across all workspaces. Shared packages are built first. |
| `pnpm test` | Unit tests: API, `@hobbi/validation`, `@hobbi/api-client`. No database needed. |
| `pnpm test:int` | API integration tests against PostgreSQL (`hobbi_test`). |
| `pnpm test:e2e` | API end-to-end tests against PostgreSQL (`hobbi_test`) and MinIO (`hobbi-test`). Every response is checked against the committed `openapi.json` (Phase 4). |
| `pnpm --filter api test:contract-coverage` | After a full `test:e2e`: fails unless every documented operation answered with a documented 2xx at least once. |
| `pnpm check:clients` | After `pnpm build`: type-checks the typed client under the web and mobile apps' own tsconfigs, and checks the client packages import nothing server-only. |
| `pnpm openapi:generate` | Builds the API, writes `apps/api/openapi.json`, and regenerates `packages/types/src/openapi.ts`. |
| `pnpm openapi:check` | The same, then fails if either file differs from what is committed (CI's drift check). |
| `pnpm --filter api db:generate --name <change>` | Generates a SQL migration from schema changes. **Review the SQL** before committing it. |
| `pnpm --filter api db:check` | Checks the migration history for consistency. |
| `pnpm --filter api db:migrate` | Applies committed migrations, using `MIGRATION_DATABASE_URL`, else `DATABASE_URL`. Requires a build. |
| `pnpm --filter api db:seed` | Adds the synthetic development accounts. Local hosts only; requires a build. |
| `pnpm --filter api admin:create --email <email> [--name <name>]` | Creates a platform admin. The password is read without echo, or from stdin when piped. Requires a build. |
| `docker build -f apps/api/Dockerfile -t hobbi-api .` | Builds the production API image. |

**Test isolation.** The integration and e2e suites always use the `hobbi_test` database and the `hobbi-test` bucket, never the development data. If `hobbi_test` is missing, they create it in the same container, refusing any database name not ending in `_test`, and then migrate it. Tables are truncated between suites. Override the targets with `TEST_DATABASE_URL` and `TEST_STORAGE_*`, as CI does.

**Notifications and push:** with `PUSH_TRANSPORT=log` (the default), pushes are printed as a summary (count and types, never tokens or text) instead of being sent; in-app notifications are at `GET /v1/notifications`. The outbox relay and the reminder sweep run only when `JOBS_ENABLED=true`. Queued messages are in the `outbox` schema (`SELECT topic, attempts, last_error FROM outbox.messages`).

**Seed data:** `pnpm --filter api db:seed` (after a build) adds five synthetic accounts to the local database: an admin, three explorers and a club account, all `@example.com`. The command refuses production and non-local hosts. It is additive and repeatable. The first run prints a random development password **once**. To get a new one, either use the password-reset flow (`POST /v1/auth/password/forgot` with `LOG_LEVEL=debug`, then follow the logged link), or delete only the seed accounts by their fixed ids, `DELETE FROM users WHERE id::text LIKE '0b8f9a2e-5c1d-4e3f-8a7b-%'`, and run the seed again. Avoid deleting by email pattern, which would also remove accounts you registered yourself. Categories come from a migration, not the seed. The seed also adds two clubs owned by `club.owner@example.com`: `budapest-climbing` (verified, active subscription, one location) and `debrecen-chess` (unverified, inactive). `budapest-climbing` gets a published activity, *Beginner bouldering*, with a weekly series (Tuesday and Thursday, 18:30 Budapest time). Its sessions cover the 90 days after the day you seed, and the daily job extends them while the API runs with `JOBS_ENABLED`. `alex@example.com` holds an approved booking, with a ticket, on the first session. This is added only when the activity itself is first seeded.
