# hobbi

pnpm 11 + Turborepo monorepo (`pnpm-workspace.yaml`: `apps/*`, `packages/*`). Each app has its own `AGENTS.md` with framework rules; read the nearest one before editing that app.

## Layout
- `apps/api`: NestJS 12 (ESM, Vitest, Drizzle, oxlint)
- `apps/web`: Next.js 16
- `apps/mobile`: Expo SDK 58 with Expo Router
- `packages/*`: `@hobbi/{api-client,config,design-tokens,i18n,types,validation}`. `types` is generated from the API's OpenAPI document (`pnpm openapi:generate`; `pnpm openapi:check` catches drift); `api-client` is the typed client both apps use; `config` holds only a shared tsconfig

## Commands
- Run pnpm from the repo root; the root `pnpm-lock.yaml` is the only lockfile.
- `pnpm dev` / `pnpm build` / `pnpm lint` / `pnpm typecheck` / `pnpm test` run `turbo run <task>` across workspaces. `typecheck` (`tsc --noEmit`) covers all three apps; `test` runs in `api` and in the packages that have unit tests (`api-client`, `design-tokens`, `i18n`, `validation`).
- One workspace: `pnpm --filter <api|web|mobile> <script>`, e.g. `pnpm --filter api test`, `pnpm --filter api test:e2e`.
- Local Postgres: `docker compose up -d` (postgres:17 on `127.0.0.1:5433`, db `hobbi`, dev-only credentials).

<!-- project-agent-setup:begin -->
## Agent efficiency
- Search relevant symbols and read only necessary files; use existing scripts, bounded output and targeted tests. Preserve full diagnostics on failure.
- Keep project rules and decisions authoritative; load detailed references and trusted skills only for matching tasks. Reuse existing context and avoid duplicate scans.
- Prefer commands or one agent for small tasks. For substantial independent work, delegate to native low-cost pas-fast/pas-balanced workers when useful; default max 2 concurrent, no nesting, bounded scope and compact evidence. Avoid overlapping writes, verify results, escalate on risk/failure, and count all worker usage.
- Make focused changes, run required quality/security checks and report results concisely. Preserve a verified handoff only when useful.
<!-- project-agent-setup:end -->

## End-to-end checks
- Setup: `docs/LOCAL_DEVELOPMENT.md` (frontend section). Record results in `docs/FRONTEND_TEST_RESULTS.md`; keep `docs/SCREEN_ENDPOINT_MATRIX.md` current (`node scripts/check-screen-matrix.mjs`).
- Frontend suites use the isolated API: `E2E_PASSWORD=… node scripts/e2e-api.mjs` (port 3012, database `hobbi_e2e`; needs `pnpm --filter api build`). The password lives outside the repo: never print it, and never print process arguments, which can contain it.
- Web and native specifics are in `apps/web/AGENTS.md` and `apps/mobile/AGENTS.md`.
