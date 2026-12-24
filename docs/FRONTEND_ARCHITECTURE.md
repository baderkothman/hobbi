# Frontend Architecture

Status: **Approved 2026-12-24** (decisions FD-01 to FD-14 in [DECISIONS.md](DECISIONS.md) Part C). **Phase 3 (foundation) implemented** on 2026-12-24. See §0 for what differs from the plan, and [FRONTEND_TEST_RESULTS.md](FRONTEND_TEST_RESULTS.md).

## 0. Phase 3 implementation notes (as built)

- **Packages:**
  - `@hobbi/design-tokens`: tokens plus the generated `tokens.css`. Theme and material attributes work on any element.
  - `@hobbi/i18n`: new.
  - `@hobbi/api-client`: errors, single-flight refresh, query and realtime helpers.
- **Web:**
  - shadcn/ui on Radix with `rtl: true`. Utilities come from `cn` (shadcn's maintained replacement for clsx plus tailwind-merge).
  - Glass is a set of Tailwind utilities: `glass`, `glass-chrome`, `glass-regular`, `glass-thick`, `glass-calm`.
  - `/{lang}` uses `next/root-params`. `dynamicParams` isn't available with Cache Components, so unknown locales get `notFound()`.
- **Native:**
  - Role groups use `Stack.Protected`.
  - **NativeTabs are deferred to Phase 4.** Phase 3 has a single signed-in screen per role, and a one-tab bar would be misleading. `expo-router/native-tabs` is present in 58.1.2.
  - Glass follows LIQUID_GLASS §2: `GlassView` on iOS 26, `BlurView` with `BlurTargetView` on Android 12+, opaque elsewhere.
- **Deviations caused by findings:**
  - Native realtime ran over long-polling until G-15 was fixed on the API; it is WebSocket-first again, proven on both simulators with the polling fallback removed.
  - Native Intl comes from the `@formatjs` polyfills (G-16, resolved).
  - `pnpm --filter api dev` works for the web app again (G-14, resolved).
  - Expo Go can't flip RTL layout (G-13).
- **Interim landing:** until P01 and each role's home ship, signed-in users land on Settings, and `/{lang}` redirects into the signed-in area. Navigation entries for unbuilt screens are declared but hidden (`ready: false`), so there are no dead links.
- **Dependencies installed** (FD-09):
  - Web: TanStack Query, socket.io-client, radix-ui, cva, lucide-react, sonner, shadcn (dev), Playwright (dev).
  - **Added by `shadcn init` and not on the approved list (awaiting your decision):**
    - `cn`, in place of the approved `clsx` plus `tailwind-merge`. It is published from `github.com/shadcn-ui/cn` by shadcn and has no install scripts; the npm name itself dates from 2013.
    - `tw-animate-css`, the animation utilities the shadcn components use.
  - Mobile: TanStack Query, socket.io-client, expo-secure-store, expo-localization, expo-blur, expo-haptics, expo-updates, AsyncStorage, Google fonts, react-native-svg.
  - Left for Phase 4: the pickers, expo-file-system, expo-notifications wiring, the date/time picker, react-table, the chart library and the QR renderer. Nothing under `apps/web`, `apps/mobile` or `packages/*` has been changed, and no dependency has been installed. The decisions that need approval are listed in §11, numbered FD-01 to FD-14. Once approved, they will be recorded in [DECISIONS.md](DECISIONS.md).

Related documents:

- [SCREEN_INVENTORY.md](SCREEN_INVENTORY.md) and [SCREEN_ENDPOINT_MATRIX.md](SCREEN_ENDPOINT_MATRIX.md)
- [NAVIGATION_AND_USER_JOURNEYS.md](NAVIGATION_AND_USER_JOURNEYS.md)
- [LIQUID_GLASS_CAPABILITY_MATRIX.md](LIQUID_GLASS_CAPABILITY_MATRIX.md)
- [COMPONENT_SYSTEM.md](COMPONENT_SYSTEM.md)
- [FRONTEND_API_GAPS.md](FRONTEND_API_GAPS.md)
- Prototype: [prototypes/hobbi-liquid-glass.html](prototypes/hobbi-liquid-glass.html)

## 1. Audit (verified 2026-12-24, branch `feat/backend-foundation`, clean tree)

| Area | Finding | Consequence |
|---|---|---|
| Workspace | pnpm 11.25.0, Turborepo 2. Tasks: `dev`, `build`, `lint`, `typecheck`, `test`, `test:int`, `test:e2e`. The root scripts include `openapi:generate`, `openapi:check` and `check:clients`. | Keep all of it. Frontend tasks join the same turbo tasks. |
| Dependency policy | `pnpm-workspace.yaml` has `allowBuilds` (esbuild only), a release-age policy with an Expo exclude list, and `networkConcurrency: 2`. | Every new dependency must pass the policy as it stands. Nothing is added to the exclude list or `allowBuilds` without your approval. |
| `apps/web` | Next.js **16.5.3**, React 19.3.1, Tailwind **4.3.3** through the `@tailwindcss/turbopack` loader (no PostCSS config), `cacheComponents: true`, `partialPrefetching: true`, TypeScript 5. Only the create-next-app template page exists, using the Geist font. | Next 16 conventions apply (`proxy.ts`, `PageProps`, Cache Components). The local docs are in `node_modules/next/dist/docs`. |
| `apps/mobile` | Expo SDK **58.1.5**, RN 0.88.2, React 19.3.0, Expo Router 58 (`src/app`), typed routes, React Compiler, Reanimated 4.7, Gesture Handler 3.3. **Already installed:** `expo-glass-effect`, `@expo/ui`, `expo-image`, `expo-symbols`. The template screens and a template `app.json` (slug and scheme `mobile`) remain. | The glass primitive is available on iOS 26. Android needs another approach (see the glass matrix). |
| Shared packages | `@hobbi/validation` (Zod 4; `./realtime` export), `@hobbi/types` (generated from `apps/api/openapi.json`), `@hobbi/api-client` (`openapi-fetch` wrapper: `createHobbiClient`, `isProblem`, `hasErrorCode`), `@hobbi/config` (base tsconfig). **`@hobbi/design-tokens` is an empty stub.** | Extend the client and fill the token package (§3). There is no competing client or hand-written types. |
| API contract | 193 operations in 22 tags, 227 schemas. RFC 9457 problems with 99 stable `ErrorCode`s, cursor pagination, Idempotency-Key on 4 operations, Socket.IO 4.8.4 on `/realtime`. | Every screen is mapped in SCREEN_ENDPOINT_MATRIX. |
| Auth | Web: the API sets the `__Host-sid` cookie (HttpOnly, Secure, Lax) on the **API host**, and CSRF is checked through Origin and Sec-Fetch-Site. Native: a ~15 min bearer JWT, with refresh tokens that rotate on every use and revoke the whole family when reused. | See §4.3. |
| Brand source | Supplied design system, found outside the repo: `~/Documents/Hobbi-Prototype/hobbi-handoff/design/` (`tokens.json`, `brand/` SVG and PNG logos, `ux-laws.md`). | Used as authoritative. |
| Not used (provenance) | `~/Developer/hobbi*`, `hobbi-archive`, `hobbi-handoff/prototype/`, `hobbi-handoff/screens/` and `Hobbi-Prototype/hobbi-prototype/` are the previous interface and implementation, so they were **not opened**. `hobbi-handoff/spec.md` and `decisions.md` were not used either, because the handoff says they were drafted from the old prototype (FD-14). The fonts are taken from their official sources, not copied out of the old prototype. | |
| Tooling missing for frontend | No TanStack Query, socket.io-client, shadcn/ui, i18n, secure-store, haptics, notifications, blur, Playwright or Maestro. | Listed for approval in §10. |

## 2. Principles

1. Clients consume the existing API only. They never touch the database, never import API internals, and never hold server secrets.
2. Contracts flow one way: Zod (`@hobbi/validation`) → OpenAPI → `@hobbi/types` → `@hobbi/api-client`. Clients may reuse the same Zod schemas for form validation. The server stays authoritative.
3. Each platform renders its own UI. Tokens, contracts, the API client, query keys and pure domain helpers are shared. React components are not.
4. Every screen handles all of these states: loading, empty, error (by problem `code`), offline, expired session, forbidden, and not found.
5. A business-rule hint in the UI (seats left, 18+, the publish checklist) is a convenience, never a gate. A server error always wins and is shown inline.

## 3. Package responsibilities (additive changes only)

| Package | Change proposed |
|---|---|
| `@hobbi/design-tokens` | **Filled for the first time** (FD-05). The TypeScript source is `src/tokens.ts`: the values from `tokens.json` plus the approved extensions in §6. It produces two outputs. `dist/tokens.css` holds CSS custom properties for light, dark and opaque, and web imports it into Tailwind 4 through `@theme`. `dist/index.js` exports a typed `themes.light`, `themes.dark` and `materials` object for React Native. The package has no runtime dependencies and is built by `tsc` plus a small Node script. |
| `@hobbi/api-client` | Adds portable, framework-free helpers: `withAuthRefresh`, an openapi-fetch middleware that does a single-flight refresh, used on native only; `problemFrom(error)`, which maps network errors, 401, 403, 404, 409, 422 and 429 to a tagged union; `fieldErrors(problem)`; `idempotencyKey()`; `queryKeys`, a factory of plain arrays per operation with no TanStack import; `paginate` helpers for `{data,page}`; and `createRealtime(io, opts)`, which takes `io` from the app, so the package does not depend on socket.io-client. Each helper is unit-tested with Vitest. |
| `@hobbi/validation` | Unchanged. Forms import its request schemas. |
| `@hobbi/types` | Unchanged and generated. |
| `@hobbi/config` | Optional: a shared Playwright and ESLint base, only if both apps need it. |
| i18n catalogue | **Decision FD-06:** a new `@hobbi/i18n` package holding JSON message catalogues for the domain vocabulary shared by both apps (status labels, category names, error codes, notification templates), or one copy per app. The recommendation is a new package: it holds data only, no UI. |

**Not created:** a shared UI package. Web uses shadcn/ui and Tailwind, and native uses React Native and Expo components.

## 4. Runtime architecture

### 4.1 `apps/web` (Next.js 16 App Router)

```text
apps/web/src/
├── proxy.ts                      # locale negotiation (cookie → Accept-Language) → /{lang}; legacy fixed paths → localized
├── app/
│   ├── reset-password/route.ts   # API-fixed URL → /{lang}/reset-password?token=
│   ├── club-invitations/accept/route.ts
│   └── [lang]/
│       ├── layout.tsx            # <html lang dir>, fonts, tokens.css, theme bootstrap script, Providers
│       ├── (public)/             # P01–P03, E02/E03/E05/E06 anonymous variants: server-rendered, anonymous fetch
│       ├── (auth)/               # A02–A07
│       ├── (explorer)/           # client-guarded explorer shell (top nav ≥ md, bottom bar < md)
│       ├── club/[clubId]/        # club shell (glass sidebar ≥ lg, bottom bar < lg)
│       ├── admin/                # admin shell (sidebar, dense tables)
│       └── dev/gallery/          # X03, notFound() in production
├── components/ui/                # shadcn/ui primitives (generated, owned)
├── components/glass/             # GlassSurface, GlassBar, GlassSheet… variants over shadcn
├── features/<domain>/            # screens' building blocks + hooks (useBookings…), per backend tag
├── lib/{api,query,realtime,i18n,theme,format}/
└── messages/{en,ar}.json         # app-specific strings (domain strings from @hobbi/i18n if FD-06)
```

- **Server vs client:**
  - Layouts, public pages and static marketing content are Server Components.
  - Interactive islands are Client Components: forms, sheets, realtime and authenticated data.
  - The `"use client"` boundary sits at the feature level, not at the root.
- **Public SEO pages** (P01 to P03) fetch anonymously on the server from `API_INTERNAL_URL || NEXT_PUBLIC_API_URL`, with Cache Components `cacheLife` limited to minutes.
- **Signed media URLs:** they expire (`urlExpiresAt`), so these images use `next/image` with `unoptimized`, or a plain `<img>`. Media must never be cached by the image optimizer beyond its expiry.

### 4.2 `apps/mobile` (Expo Router)

```text
apps/mobile/src/
├── app/
│   ├── _layout.tsx                 # Providers: QueryClient, Theme, I18n, Session, Realtime, GestureHandler
│   ├── (auth)/                     # welcome, sign-in, register, forgot-password
│   ├── (onboarding)/interests.tsx
│   ├── (restricted)/pending-deletion.tsx
│   ├── (explorer)/(tabs)/          # discover, bookings, community, messages, profile (NativeTabs)
│   ├── (club)/(tabs)/              # dashboard, requests, activities, inbox, more
│   ├── activity/[activityId].tsx, club/[clubId].tsx, booking/[bookingId]/…, conversation/[id].tsx …
│   └── dev/gallery.tsx             # __DEV__ only
├── components/glass/               # Glass (iOS GlassView | Android BlurView | opaque), GlassBar, Sheet
├── components/ui/                  # Button, TextField, Chip, Badge, ListRow, Skeleton…
├── features/<domain>/
└── lib/{api,query,realtime,i18n,theme,secure-session,haptics}/
```

- Expo Router's role groups are chosen from `accountType` in `accounts.getMe`. A club account never mounts the explorer group, and an admin on native sees a "Use the web console" screen (FD-03).
- The tabs use `expo-router/native-tabs` (SDK 58 import path). On iOS 26 they render the system Liquid Glass tab bar, and on Android Material tabs (maximum 5). The glass matrix explains the fallbacks.

### 4.3 Authentication and session

| | Web | Native |
|---|---|---|
| Credential | `__Host-sid` cookie on the API host, `credentials: 'include'` | Bearer access token in memory; refresh token in `expo-secure-store` |
| Login | `auth.login {client:'web'}` | `auth.login {client:'native'}` returns `tokens` |
| Refresh | n/a (server session) | `auth.refreshToken`, **single-flight**: concurrent 401s wait on one refresh promise. A parallel refresh would reuse an old token and revoke the whole family. |
| Bootstrap | `accounts.getMe` on the client sets the role shell, or the restricted session for `pending_deletion` | Same, after loading the refresh token |
| Route protection | A client-side guard for UX only. The API enforces every rule. | Expo Router redirects by group |
| Expiry | A 401 opens A08 (keeping drafts) and then routes to sign-in | Refresh fails, or `session.revoked`, triggers secure sign-out |
| Logout | `auth.logout`, clear the query cache, disconnect the socket | Also unregister the push device, then delete the secure-store keys |

**Web topology (FD-02).**

- `__Host-` cookies are bound to the API host. In production, `app.example.com` (Next.js) never sees the session, so **authenticated data loads in the browser**, and server components render only anonymous or public data.
- Locally, both run on `localhost` and cookies ignore ports, so server-side session reads would *appear* to work and then fail in production. They are therefore not used.
- The alternative is a same-origin rewrite (`/api/*` → API through Next.js, which DEPLOYMENT and API_STANDARDS already list as deferred). It would let server components read the session, but it changes the cookie host and the CORS and CSRF origins. It is not proposed for Phase 3.

### 4.4 Server state (TanStack Query v5)

- **Query keys** come from `@hobbi/api-client` `queryKeys`, for example `['bookings','mine',{status,when}]`.
- **Retries:**
  - Queries retry only on network errors and 5xx, with up to 2 retries and jittered backoff.
  - 4xx responses are never retried.
  - 429 waits for `Retry-After`.
- **staleTime:**
  - 30 s by default.
  - For data that carries signed media, it is the smaller of 5 min and (`urlExpiresAt` − 60 s).
  - 24 h for categories.
- **Pagination:** `useInfiniteQuery` with `page.nextCursor`. A filter change resets the cursor, because a cursor is valid only with the same filters.
- **Optimistic updates** only where they can be reversed and the server cannot refuse on business grounds: like and unlike, follow and unfollow, mute, mark read, attendance toggle (rolled back on error). **Never** for booking requests, approvals, waitlist acceptance, publishing, suspensions or anything that capacity or verification can reject.
- **Mutations with Idempotency-Key** (`bookings.create`, `campaigns.send`, `media.initiateUpload`, `messaging.broadcastToParticipants`): the key is generated once per user intent and reused on retry. Messages use `clientMessageId`.
- **Errors:**
  - `VALIDATION_FAILED` `errors[].path` maps to form fields.
  - 409 and 422 codes map to localized inline explanations, for example `SESSION_FULL` → "This session just filled up. Join the waitlist?"
  - 403 shows the forbidden state, and 404 the not-found state.

### 4.5 Realtime (socket.io-client 4.8.x, matching the server's 4.8.4)

- **One connection per signed-in app** to `${API_URL}/realtime`. Web uses `withCredentials`; native uses `auth: { token }`, re-read on every reconnect.
- **Events feed the cache:**
  - `message.created`: append to `['messages',conversationId]` (deduplicated by `id` or `clientMessageId`) and update the inbox entry.
  - `conversation.read`: update the read receipts.
  - `unread.counts`: update the badges.
  - `notification.created`: prepend to the list, then invalidate the entities named in `data` (a booking, waitlist entry or membership).
  - `session.revoked`: sign out (`token_expired` → refresh, then reconnect).
- **On reconnect**, invalidate the inbox, the open conversation and notifications, because delivery is at most once.
- **Listeners are removed when the component unmounts.** The socket disconnects on sign-out and while the native app is backgrounded for more than 30 s.

### 4.6 Media uploads

`media.initiateUpload` (with an Idempotency-Key) → `PUT` to the presigned URL (web: `fetch` with progress through XHR; native: `expo-file-system` upload) → `media.completeUpload` → show `pending_moderation`. Status changes arrive through `moderation.decided` notifications. The UI never says media is "live" before it is `approved`. Verification documents are labelled "Private: only you and Hobbi staff can see this".

## 5. Localization and direction

- **Languages:** `en` (LTR) and `ar` (RTL). Supported markets, currency and digits are still open (Q-06), so see FD-07.
- **Web:**
  - `/{lang}` segment. `proxy.ts` picks the language from the `hobbi_lang` cookie, then `Accept-Language`, then `en`.
  - `<html lang dir>` is rendered on the server, so there is no RTL flash.
  - Layout uses CSS logical properties only (`ms-*`, `me-*`, `start`, `end`), and directional icons are mirrored with `rtl:-scale-x-100`.
- **Native:**
  - `expo-localization` (`supportsRTL: true`) plus a persisted override. Switching between LTR and RTL calls `I18nManager.forceRTL` and then `Updates.reloadAsync()`. That needs a development build; in Expo Go the user is told to restart (G-13).
  - Styles use `start` and `end`, and `marginStart` rather than `marginLeft`.
- **Domain strings:** category by `slug`, status by enum, error by `code`, notification by `type` (G-03).
- **Mixed content:** user-generated text is wrapped in `<bdi>` on web or `writingDirection: 'auto'` on native. Phone numbers, ticket codes and emails are forced LTR.
- **Formatting:** `Intl.DateTimeFormat` and `Intl.NumberFormat` with the venue's `timezone` for session times (labelled "local time" when it differs from the device). Money is formatted from `amountMinor` and `currency`. Dates are formatted on the server in the request locale, or after hydration through the inline-script pattern in Next's "preventing flash" guide, so there are no hydration mismatches.

## 6. Design tokens: supplied plus proposed extensions (FD-05)

**Supplied (authoritative, unchanged):**

- Brand colours: teal `#087F72`, teal-dark `#06625A`, coral `#FF8066`/coral-ink `#AD3B24`, yellow `#FFC857`/yellow-ink `#6E4C00`, mint `#F4FAF7`, forest `#203832`, plus the 100/50 tints.
- Neutrals: the colour neutrals in `tokens.json`.
- 8 category pairs.
- Inter plus Noto Sans Arabic.
- Type scale `t-xs`…`t-4xl`.
- Radii `r-s` 10, `r-m` 14, `r-l` 20, `r-xl` 28, `r-full`.
- Shadows `shadow-1`…`3`.
- Easing `cubic-bezier(.2,.8,.2,1)`.
- Gutter 16 px and tab bar 66 px.

**Proposed additions** (all previewed in the prototype):

| Group | Proposal |
|---|---|
| Dark theme | `bg #0E1A17`, `surface #15231F`, `surface-2 #1C2D28`, `ink #E6F1EC`, `muted #9DB5AC`, `line #2A3D37`, `line-strong #3A524B`, `accent-text #5FD3C3` (teal used for text on dark), `coral-text #FF9C86`. Primary fills keep the brand teal `#087F72`, which gives white text about 5:1. Category pairs are darkened by mixing each ink into `bg`. |
| Spacing | A 4 px base: `0, 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64`. |
| Type | Weights 400, 500, 600 and 700. Line height 1.2 for headings and 1.5 for body, plus 0.1 for Arabic. Tabular numbers for data. |
| Motion | Durations of 120, 200 and 320 ms with the supplied easing. Native springs: `damping 18, stiffness 220`. Reduced motion means a cross-fade only. |
| Status | Each status has a fixed badge style everywhere (UX law 11). Yellow means only "waiting on a decision": a pending booking, an unanswered waitlist offer, and admin or club queue counts. This is a slight widening of UX law 7 (FD-12). Approved, active, published and verified are teal. Rejected, failed and removed use the coral ink. Cancelled, expired, withdrawn and archived are neutral. Needs-info and escalated use a teal outline. |
| Categories | The 4 new pairs: `dance #F6DDF7/#6E2A78`, `food-drink #FCE3CF/#7A3E0E`, `technology #DCE3F0/#2E3F66`, `volunteering #DDEFF6/#1F5670`. The 8 existing pairs are mapped to API slugs (D-G1). |
| Glass materials | `chrome`, `regular`, `thick`, `opaque` and `tint-*`, specified in LIQUID_GLASS_CAPABILITY_MATRIX §3. |
| Z-index | `base 0, sticky 10, nav 20, overlay 40, sheet 50, toast 60`. |

## 7. Theming and preferences

- **Appearance:** light, dark or system (default system), plus a separate **Reduce transparency** switch (FD-10). Reduce transparency starts from `prefers-reduced-transparency` where the browser supports it (Chromium today) and from `AccessibilityInfo.isReduceTransparencyEnabled()` on iOS. It is always available manually.
- **Web:**
  - Stored in the cookies `hobbi_theme` and `hobbi_material`.
  - An inline script in `<head>` sets `data-theme` and `data-material` before the first paint.
  - Components read only CSS variables.
- **Native:** stored in AsyncStorage (not secret), and provided through a `ThemeProvider` built on `useColorScheme`.

## 8. Accessibility baseline

- WCAG 2.2 AA:
  - Text contrast is at least 4.5:1, measured against the **worst case** behind a glass surface, so its tint has a minimum opacity.
  - Focus rings are 2 px teal with an offset, and always visible on glass.
  - Targets are at least 44×44.
- Every interactive control has a name. Status is never shown by colour alone: each badge has a label plus an icon shape.
- **Web:** keyboard support for every flow. Dialogs and sheets use Radix focus traps. A skip link. `aria-live` for toasts and realtime counts.
- **Native:** `accessibilityRole`, `accessibilityLabel` and `accessibilityState`. Dynamic Type and font scale up to 200% with wrapping layouts. Haptics only on confirmation or error, never alone as the signal.

## 9. Environment and local development

| App | Template (non-secret) | Variables |
|---|---|---|
| web | `apps/web/.env.example` | `NEXT_PUBLIC_API_URL` (for example `http://localhost:3002`), `API_INTERNAL_URL` (optional, server-only, anonymous public fetches), `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_DEV_GALLERY` (development only) |
| mobile | `apps/mobile/.env.example` | `EXPO_PUBLIC_API_URL` |

**Physical phones:**

- A phone cannot reach `localhost`. Set `EXPO_PUBLIC_API_URL=http://<your-LAN-IP>:3002`. The API already binds `0.0.0.0`, and native requests send no `Origin`, so `CORS_ORIGINS` doesn't apply.
- To test the **web** app from a phone, add `http://<LAN-IP>:3000` to the API's `CORS_ORIGINS` and set `AUTH_COOKIE_SECURE=false`. That is development only, as LOCAL_DEVELOPMENT §3 notes.
- This will be documented in LOCAL_DEVELOPMENT.md in Phase 3. No IP address or production domain is hardcoded.

## 10. Dependency proposal (none installed; FD-09)

- Versions are resolved at install time and must pass the workspace release-age policy.
- Expo modules are installed with `npx expo install`, which pins them to SDK 58.
- The web versions below are the current registry versions as of 2026-12-24, for reference.

| Package | App | Why | Expo Go |
|---|---|---|---|
| `@tanstack/react-query` (5.108.x) | web, mobile | Server state | yes |
| `socket.io-client` (4.8.4, matching the server) | web, mobile | Realtime | yes |
| shadcn/ui CLI (`shadcn` 4.24.x) plus `radix-ui`, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react` | web | Primitives and icons. ⚠ `shadcn init` may try to add a PostCSS config; this repo uses the Turbopack Tailwind loader, so the init is reviewed by hand. | n/a |
| `next/font/google` (built in): Inter, Noto Sans Arabic | web | Brand fonts, self-hosted by Next | n/a |
| `expo-secure-store` | mobile | Refresh token | yes |
| `expo-localization` | mobile | Locale and RTL | yes |
| `expo-blur` | mobile | Android and iOS < 26 glass fallback (`BlurTargetView`, `dimezisBlurView`) | yes |
| `expo-haptics` | mobile | Confirmation and error feedback | yes |
| `expo-notifications`, `expo-device` (installed) | mobile | Push registration | **no** (development build) |
| `expo-updates` | mobile | `reloadAsync` after an RTL change, and EAS Update | partial |
| `@expo-google-fonts/inter`, `@expo-google-fonts/noto-sans-arabic` | mobile | Brand fonts | yes |
| `react-native-svg` plus a QR renderer (FD-11) | mobile | Logo and ticket QR | yes |
| `expo-camera` (FD-11, optional) | mobile | Scanning tickets at check-in | yes |
| `expo-image-picker` | mobile | Photo and video for avatars, posts, stories, logo, cover, activity cover (E13, E14, E23, C05, C08) | yes |
| `expo-document-picker` | mobile | Verification documents, PDF or image (C04) | yes |
| `expo-file-system` | mobile | Presigned `PUT` uploads with progress (§4.6) | yes |
| `@react-native-async-storage/async-storage` | mobile | Non-secret preferences: theme, material, language, selected club, drafts (§7) | yes |
| `@react-native-community/datetimepicker`, or `@expo/ui` pickers if they cover both platforms (checked in Phase 3) | mobile | Session and series scheduling (C09), campaign scheduling (C20) | yes |
| `@tanstack/react-table` | web | Headless sorting and responsive tables for Club and Admin | n/a |
| `sonner` (through shadcn) | web | Toasts | n/a |
| Chart library (chosen in Phase 3; it must render SVG and take tokens) | web | Club analytics, admin statistics | n/a |
| `@playwright/test` (1.66.x) | web (dev) | E2E, responsive and visual checks | n/a |
| Maestro CLI (not an npm package) | mobile QA | Native flows | n/a |
| `@sentry/nextjs`, `@sentry/react-native` | both | **Only if approved** (D-011) | n/a |

## 11. Decisions requested

| ID | Decision | Recommendation |
|---|---|---|
| FD-01 | Work on a new branch (`feat/frontend-foundation`) off the current branch, rather than continuing on `feat/backend-foundation`. | Yes |
| FD-02 | Web auth topology: client-side credentialed calls to the API host, with server rendering for public data only. The same-origin rewrite is deferred. | Yes |
| FD-03 | Admin console is **web only**. A native admin sign-in shows "Use the web console". | Yes |
| FD-04 | Host roles. **Recommended:** one web origin (for example `www.example.com`) that serves the public pages, the authenticated app and `/admin` by path, with the API on `api.example.com`. That needs a single `CORS_ORIGINS` entry and no host routing. **Alternative:** split hosts (`example.com` public, `app.example.com` app, optional `admin.example.com`). Every web origin then goes into `CORS_ORIGINS` and the CSRF allowlist, and `proxy.ts` routes by host. | One origin, path-based |
| FD-05 | Token extensions in §6 (dark palette, spacing, 4 category pairs, glass materials). Approving them also lifts ARCHITECTURE.md §3's "`@hobbi/design-tokens`: n/a, must not be changed in this phase", for the frontend phase. | Approve or adjust after the prototype |
| FD-06 | A new `@hobbi/i18n` package (data only) for the shared domain vocabulary. | Yes |
| FD-07 | Arabic digits: Western (`ar-u-nu-latn`) or Arabic-Indic. Default currency for display (the seed uses EUR). Depends on Q-06 markets. | Western digits until Q-06 |
| FD-08 | Mobile identity: app name "Hobbi", slug `hobbi`, scheme `hobbi`, iOS bundle id and Android package (for example `com.<org>.hobbi`), icons and splash from `design/brand`. | Needs your org id |
| FD-09 | Approve the dependency list in §10. | Yes |
| FD-10 | Offer an in-app "Reduce transparency" switch in addition to OS detection. | Yes |
| FD-11 | Tickets: show the ticket code as text and as a QR code. Check-in by typing the code (Phase 4) or scanning with the camera (adds `expo-camera`). | QR display plus manual entry first |
| FD-12 | ux-laws conflicts: drop the "yellow Pro highlight" rule. Show "Attended" from attendance data, not a Completed booking state. Widen "Pending is the only yellow" to "yellow means waiting on a decision": pending bookings, unanswered spot offers, queue counts. | Yes |
| FD-13 | Backend gaps G-07 (club viewer state, High), G-04 and G-01: approve additive API changes, or accept the interim UX. | Approve G-07 at least |
| FD-14 | Whether `hobbi-handoff/spec.md` and `decisions.md` may be used as product input. They were not read, because they were drafted from the old prototype. | Your call |

## 12. Risks

- **Next 16 / Cache Components:** authenticated client islands inside cached layouts need `Suspense` boundaries. Each new layout is verified with `next build`.
- **shadcn with Tailwind 4 through the Turbopack loader:** the setup is done by hand, and `next build` verifies it.
- **Android blur performance:** limited to chrome and overlays, never per list item. Below API 31 the material is opaque (see the glass matrix).
- **TypeScript versions:** web uses 5.x, mobile 6.x and the packages 5.9. Shared packages keep emitting declarations that TypeScript 5 can read (D-012).
- **Expo Go limits:** push, RTL reload and possibly `native-tabs` details need a development build. QA plans for EAS development builds.
- **Native socket Origin:**
  - WEBSOCKET_EVENTS rejects any handshake whose `Origin` is outside `CORS_ORIGINS`, whatever the credential and on both transports.
  - React Native's WebSocket, Android in particular, may send a default `Origin` derived from the target URL.
  - The first Phase 3 realtime task is a native handshake with a bearer token on Android and iOS against the local API. If it is refused, the fix is a backend decision and goes in FRONTEND_API_GAPS. The client never spoofs a header.
