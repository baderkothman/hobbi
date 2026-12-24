# Frontend Deployment

Status: **Preparation only** (2026-12-24). Nothing has been deployed, linked, provisioned or published. Each live step needs your approval and account access.

- Hosting, DNS and the API are covered in [DEPLOYMENT.md](DEPLOYMENT.md). This file adds what the two clients need.
- The domains are placeholders until you confirm the real ones (FD-04: one web origin serving the public pages, the app and `/admin`, plus a separate API host).

## Web: Vercel (`apps/web`)

| Setting | Value |
|---|---|
| Root directory | `apps/web` (Vercel installs from the workspace root through `pnpm-lock.yaml`) |
| Install and build | Vercel defaults for pnpm and Next.js. Turborepo builds the workspace packages first (`build` depends on `^build`). |
| Node | 24.x (matches CI) |
| Environment | `NEXT_PUBLIC_API_URL=https://api.example.com` per environment (Preview points at staging). `NEXT_PUBLIC_DEV_GALLERY` is unset in Production; preview environments only. |
| API side | Add the web origin (for example `https://www.example.com`) to the API's `CORS_ORIGINS`. The CSRF trusted origins and the Socket.IO origin check both use that list. |
| Cookies | The session cookie `__Host-sid` belongs to the API host. The browser sends it with `credentials: 'include'` because the web and API hosts are the same site (FD-02). |
| Fonts | `next/font/google` downloads Inter and Noto Sans Arabic **at build time** and serves them from the app, so there are no runtime requests to Google. |
| Checks before go-live | `pnpm --filter web build` with production variables, then the Playwright suite against staging (`E2E_API_URL`, staging test accounts). |

## Mobile: Expo EAS (`apps/mobile`)

**Blocked by FD-08.** The iOS `bundleIdentifier` and the Android `package` must be chosen before any EAS build. They are hard to change after a store release.

When unblocked (each step needs your approval):

1. `npx eas-cli@latest init` links the project and writes `extra.eas.projectId` and `owner` to `app.json`.
2. Add `eas.json` with three profiles:
   - `development`: development client, internal distribution, `EXPO_PUBLIC_API_URL` set to staging or LAN.
   - `preview`: internal, staging API.
   - `production`: store, production API.
3. Add `ios.bundleIdentifier` and `android.package`, plus associated domains and app links for G-09 once the web domain is fixed.
4. Configure `expo-updates` (`runtimeVersion` policy and the `updates.url` written by `eas update:configure`) so EAS Update can ship JS-only fixes.
5. Push notifications (Q-11): EAS credentials, then `PUSH_TRANSPORT=expo` on the API. Registration (E30) is built in Phase 4 and tested on a physical device before it is enabled.
6. Builds:
   - `eas build --profile development` for RTL, glass and push QA.
   - `preview` for stakeholders.
   - `production` together with `eas submit`, after store listings exist.

## Environment templates

- `apps/web/.env.example`: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_DEV_GALLERY`.
- `apps/mobile/.env.example`: `EXPO_PUBLIC_API_URL` (optional in development).
- Neither app holds a secret. Every value is public and is inlined at build time.

## Rollback

- **Web:** promote the previous Vercel deployment.
- **Mobile:** republish the previous EAS Update to the channel, as long as the runtime version is unchanged. Otherwise ship a new store build.
- **API compatibility:** because the API changes are additive (API_STANDARDS §1), older clients keep working.
