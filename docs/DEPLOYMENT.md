# Deployment Guide

Status: **Prerequisites and plan only** (updated 2026-12-24, Phase 4). The API image was verified locally **in production mode** (`NODE_ENV=production`, placeholder secrets, a TLS-only PostgreSQL):

- **Boot:** it boots on `PORT=8080` as a non-root user, migrates a clean database, and reports `healthy` through its HEALTHCHECK.
- **Health:** `/health/ready` answers 503 while the database is down and 200 again once it returns.
- **Shutdown:** SIGTERM disconnects live Socket.IO clients and exits 0 in under a second.
- **Leaks:** logs hold no passwords, tokens or emails, and error bodies hold no stack traces.
- **Image contents:** no `.env`, tests, sources, `.git` or development tooling (`typescript` and `@types/node` ship only as dependencies of `@nestjs/swagger` and `socket.io`).

Nothing has been provisioned, linked or deployed. Each live step needs your explicit approval and access to the account. The domains below are placeholders until you confirm the real one.

## 1. Target topology

| Component | Host | Domain role (placeholder) |
|---|---|---|
| Web (`apps/web`) | Vercel, with the project root directory set to `apps/web` | `app.example.com` (marketing site on `example.com`) |
| API (`apps/api`) | Railway, Docker build from `apps/api/Dockerfile`, build context at the repo root | `api.example.com` |
| Admin (optional, later) | Vercel | `admin.example.com` |
| Mobile (`apps/mobile`) | Expo EAS Build and EAS Update, then App Store and Google Play | n/a |
| Database | Neon PostgreSQL 17: branch `main` for production, branch `staging` | n/a |
| Media | Cloudflare R2, one **private** bucket per environment | n/a. No public bucket access, signed URLs only. |
| DNS | Cloudflare | All of the above |
| Errors | Sentry, optional (D-011). **Not integrated yet:** no SDK is installed; adding it needs your approval. Until then errors are in the JSON logs. | n/a |
| Redis | Upstash, **not used in v1** (D-009). Only needed for multi-instance Socket.IO or rate limiting. | n/a |

## 2. Prerequisites checklist

- [ ] Confirm the domain, and which Cloudflare zone and account to use.
- [ ] **Neon:**
  - Create the project and pick a region close to the Railway region.
  - Create the branches `main` and `staging`.
  - Create two roles: `hobbi_app` for runtime, with DML only, and `hobbi_migrator` for DDL.
  - Collect the **pooled** URL for `DATABASE_URL` and the **direct** URL for `MIGRATION_DATABASE_URL`, both with `sslmode=verify-full`.
  - In production, revoke `UPDATE` and `DELETE` on `audit_logs` from `hobbi_app`.
- [ ] **Railway:**
  - Create the project and one service per environment, with source pointing at this repo and the Dockerfile path set to `apps/api/Dockerfile`.
  - Health check path: `/health/ready`.
  - Pre-deploy command: `node dist/database/migrate.js` (inside the image), which uses `MIGRATION_DATABASE_URL`.
  - Set every variable from `apps/api/.env.example`. Production refuses to start without TLS to the database, `https` CORS origins, the secure cookie, SMTP mail and an scrypt cost of at least 17.
  - Set `SHUTDOWN_GRACE_MS` to about 5000 so readiness fails before connections close.
  - **Set `TRUST_PROXY=1`.** Railway terminates traffic at its proxy. With the default of 0, every request appears to come from the proxy's address, which collapses per-IP rate limits for anonymous callers into a single shared bucket.
  - Leave `PORT` to Railway.
- [ ] **R2:**
  - Create one bucket per environment.
  - Create an API token scoped to that bucket, with object read and write.
  - Set a CORS rule that allows `PUT` and `GET` from the web origin, for presigned uploads from the browser.
  - Set a lifecycle rule that aborts incomplete multipart uploads.
  - Set a lifecycle rule that **expires objects under `uploads/` after 1 day**. Staging uploads are copied to `media/` on completion; the hourly sweep deletes leftovers, and this rule is the backstop.
- [ ] **Email:** choose a provider and verify the sending domain (Q-10).
- [ ] **Expo:**
  - Create the EAS project and link it to `apps/mobile`.
  - Configure push credentials (Q-11).
  - Set `EXPO_PUBLIC_API_URL` for each build profile.
  - On the API: `PUSH_TRANSPORT=expo` (required in production). If enhanced push security is enabled for the project, store `EXPO_ACCESS_TOKEN` in the secret store.
  - Watch the outbox: `SELECT count(*) FROM outbox.dead_letters` should stay at zero. Dead letters hold notification ids only, and can be requeued after a fix (`@nestjs/outbox`'s `OutboxDeadLetters`).
- [ ] **Vercel:**
  - Create the project with root directory `apps/web`.
  - Set `NEXT_PUBLIC_API_URL`.
  - Add the web origin to the API's `CORS_ORIGINS`.
- [ ] **Sentry** (optional, not integrated): approve adding the SDK first; then create the project and set `SENTRY_DSN`. Keep Observe unlinked.
- [ ] **Swagger in production (Q-60, decided: served by default):** `/docs` and `/docs/openapi.json` are public unless `SWAGGER_ENABLED=false`; set it to `false` here if this deployment should not expose them.
- [ ] **Secrets:** store them in each platform's secret store only. They are never committed, and `.env.example` lists names only.

## 3. Release flow (planned)

1. Open a PR. CI runs lint, typecheck, build, unit, integration and e2e tests (every response checked against `openapi.json`), contract coverage, the client consumption check, `openapi:check`, and `docker build`. **The workflow has not run on GitHub yet** (no remote).
2. Merge to `main` and deploy to staging. Railway runs the pre-deploy migration against the Neon `staging` branch, then rolls out the new image.
3. Promote to production the same way, against the Neon `main` branch.

**Migrations** must be backward compatible with the previous release (expand, then contract), so that rollback can be done by redeploying the previous image.

**Rollback:** redeploy the previous Railway deployment. If data is damaged, use Neon's point-in-time branch restore. **Never** run `drizzle-kit push` against a hosted database.

## 4. Runtime requirements for the API

- It listens on `process.env.PORT`, bound to `0.0.0.0`.
- It handles SIGTERM gracefully, within Railway's drain period.
- It loads its configuration only from environment variables, validated when it starts. A missing secret means the API refuses to start, rather than falling back to a default.
- **Liveness:** `/health/live`.
- **Readiness:** `/health/ready`, which checks the database and storage.
- It runs as a single instance until the multi-instance prerequisites in [WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md#scaling-beyond-one-instance-not-enabled) are met.
