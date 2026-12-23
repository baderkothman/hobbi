# Test Results

This file records only checks that were actually run, newest first. A check that hasn't been run is listed under **Not run**, never as passed.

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
