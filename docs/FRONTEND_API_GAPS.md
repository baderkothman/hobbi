# Frontend API Gap Report

Status: **Reviewed 2026-12-24.** G-07 is approved as an additive API change (FD-13) and will be built before E06; G-01 and G-04 keep the interim UX. Every item was checked against `apps/api/openapi.json` (193 operations) and the docs it cites.

- No backend code has been changed, and none will be without your approval.
- Until a gap is resolved, the affected UI either uses the workaround listed below or is marked **blocked**. It never invents data or shows fake success.

**Severity:**

- **High:** a required workflow cannot be built correctly.
- **Medium:** it can be built, but the UX or cost is clearly worse.
- **Low:** polish.

## API contract gaps

### G-07: club pages don't return the explorer's membership state (High) — ✅ resolved 2026-12-24

**Resolved:** `discovery.getClub` now returns `membershipMode` and `explorer: { following, muted, membership: { id, status } | null }`. `explorer` is null for anonymous callers, clubs and admins. Search results don't carry these fields. Tests are in `test/community.e2e-spec.ts`.

| | |
|---|---|
| **Affected screens** | E06 Club profile, P03 |
| **Evidence** | `discovery.getClub` returns `ClubView`, whose `viewer` field is only for staff. No operation lists the explorer's own memberships. `membershipMode` can be read only through the staff-only `clubs.getSettings`. Follow and mute state *can* be derived: `social.listFollowing?userId=<me>&type=club` returns followed clubs with `muted`. It is paginated, though, so checking one club means walking the list. |
| **Effect** | The page can't show "Member" or "Request pending", and can't decide between "Join" and "Request to join". After a reload, `community.withdrawMembershipRequest` (which needs `requestId`) can't be called. "Following" costs a paged scan. |
| **Expected capability** | An additive, optional `explorer` block on `ClubView` for signed-in explorers: `{ following, muted, membership: { id, status } \| null }`, plus a public `membershipMode`. A minimal alternative is `GET /v1/me/memberships`. |
| **Interim** | Follow and mute state come from the cached own-following list, fetched in full once per session and updated on follow or unfollow. "Join" shows the result as returned (`active` or `pending`). The withdraw action is offered only in the same session. Marked partial. |

### G-01: admins have no detail view for unpublished or draft activities (Medium)

| | |
|---|---|
| **Affected screens** | AD06 Activities |
| **Evidence** | `admin.listActivities` returns summaries. `discovery.getActivity` shows unpublished and draft activities only to the club's staff with `activities.manage`, and admins aren't mentioned. |
| **Effect** | An admin can't read the full description of an activity they unpublished, or of one that was reported, before deciding. |
| **Expected capability** | `admin.getActivity`, or admin access through `discovery.getActivity`, audit-logged. |
| **Interim** | AD06 shows the summary fields. When a report concerns the activity, it links to the report detail. |

### G-04: the club dashboard has no booking or session sections (Medium)

| | |
|---|---|
| **Affected screens** | C03 Dashboard |
| **Evidence** | `ClubDashboard` has `club`, `verificationStatus`, `subscription` and `counts{managers,pendingInvitations,locations}`. Its description says "Booking, activity and message sections join as those features land". Lists have no totals (API_STANDARDS §6). |
| **Effect** | The "N requests waiting" and "today's sessions" figures each need extra calls, and a count can only be shown as "20+". |
| **Expected capability** | Add `pendingBookings`, `sessionsToday`, `upcomingSessions` and `unreadConversations` to `ClubDashboard`. |
| **Interim** | The pending figure comes from `bookings.listForClub?status=pending&limit=20` plus `hasMore`. Totals come from `analytics.getClubOverview` and the unread count from `messaging.getUnreadCount?asClubId`. |

### G-03: server-generated text is in English only (Medium; depends on Q-06)

| | |
|---|---|
| **Affected screens** | E20 Notifications, push notifications, every category label, error details, emails |
| **Evidence** | `CategoryView.name` is English only (DECISIONS: 12 categories, English, Q-06). `NotificationView.title`/`body` are generated on the server. The problem `title`/`detail` is English. No operation reads `Accept-Language`. |
| **Effect** | An Arabic interface would show English category names, notifications and push text. |
| **Expected capability** | Either `Accept-Language` support, or structured notification `data` that carries the display parameters (activity title, club name, session time) so clients can render localized templates. Localized category names (`nameAr`, or a `names` map). Push text is localized on the server for each device's language, which needs G-06. |
| **Interim** | Clients translate categories by `slug`, notifications by `type` (falling back to the server text when a template needs a name that isn't in `data`), and errors by `code`. Push stays in English. |

### G-06: no server-side user preferences (Low/Medium)

| | |
|---|---|
| **Affected screens** | E24 Settings, E30 Push |
| **Evidence** | `UpdateMeRequest` has no language, appearance or notification-preference fields. No notification-preferences operation exists (mute exists only per conversation or per followed club). |
| **Effect** | Language and theme are stored per device. Push language can't follow the user. People can't choose which notification types they receive. |
| **Expected capability** | `locale` on the profile and the push device. Optionally, per-type notification preferences. |
| **Interim** | Preferences are stored on the device: a cookie on web, secure or async storage on native. No notification-preferences screen. |

### G-02: no list of the owner's own media (Low)

| | |
|---|---|
| **Affected screens** | E29 Media status |
| **Evidence** | `media.get` takes a single id. There is no `GET /me/media`. |
| **Effect** | Moderation states (pending, rejected, appealed) can be shown only where the media is embedded (avatar, post, logo, cover, story) or through `moderation.decided` notifications. There can't be a single "My uploads" screen. |
| **Interim** | The status is shown on each item. The notification deep-links to E29 with the media id. |

### G-10: explorers can't list session announcements (Low)

| | |
|---|---|
| **Affected screens** | E08 Booking detail |
| **Evidence** | `attendance.sendAnnouncement` exists, but no explorer-side read operation does. Announcements reach explorers only as `announcement` notifications. |
| **Interim** | E08 shows the announcement notifications whose `data` matches the session. |

### G-11: no per-club story list (Low)

| | |
|---|---|
| **Affected screens** | E06 Club profile, C15 |
| **Evidence** | `community.listStoryFeed` returns stories from accounts you follow, plus your own. No operation returns one club's stories. |
| **Interim** | The club profile shows no stories rail. C15 shows the club's own stories from the feed. |

### G-17: no geocoding, so search can't filter by a typed place (Medium; found in Phase 4)

| | |
|---|---|
| **Affected screens** | E02 Search, C06 Locations |
| **Evidence** | `discovery.searchActivities` filters by `lat`, `lng` and `radiusKm` only. `clubs.createLocation` requires `location: { lat, lng }`. No operation turns an address or city into coordinates, and the clients must not call a third-party geocoder without approval (it would send users' searches and club addresses to another provider). |
| **Effect** | Explorers can't search "near Budapest". Clubs type coordinates by hand or use "Use my current location". |
| **Expected capability** | Either a server-side geocoding operation (for example `GET /v1/geocode?q=`, with the provider, cost and data-sharing decision made by you), or an approved client-side provider. |
| **Interim** | E02 has no location filter; "near me" from browser or device geolocation can be added without a provider. C06 offers "Use my current location" and explains the coordinate fields. |

### G-18: a booking doesn't say whether it was reviewed (Low; found in Phase 4)

| | |
|---|---|
| **Affected screens** | E08 Booking detail |
| **Evidence** | `BookingView` has no review or attendance field, and `ReviewView` (from `reviews.listMine`) has no `bookingId`; it carries `activity.id` and `sessionStartsAt`. |
| **Effect** | E08 finds an existing review by matching activity and session start in the first page (100) of the person's reviews. Someone with more reviews, or two bookings of one session, could see the form again; posting then fails safely with `REVIEW_EXISTS`, which the page handles. Absent explorers learn they can't review only when posting fails (`REVIEW_NOT_ALLOWED`). |
| **Expected capability** | An additive `bookingId` on `ReviewView`, or `review: { id, rating } \| null` and `attendance` on the explorer's `BookingView`. |
| **Interim** | As described; the API stays the authority (BR-REV-1). |

### G-19: no way to fetch one waitlist entry (Low; found in Phase 4)

| | |
|---|---|
| **Affected screens** | E10 Waitlist offer |
| **Evidence** | Waitlist entries are reachable only through `waitlists.listMine` (filters `sessionId`, `active`). There is no `GET /v1/waitlist-entries/{entryId}`. |
| **Effect** | E10 loads the explorer's entries for the session named in the link (`?session=`, taken from the notification's `data.sessionId`) and picks the entry by id. Without the session it reads the first 100 entries. |
| **Expected capability** | An additive `GET /v1/waitlist-entries/{entryId}` for the entry's explorer. |
| **Interim** | As described. Links from notifications and the waitlist list always carry the session. |

### G-20: `waitlist.offer_expiring` is never sent (Low; found in Phase 4)

| | |
|---|---|
| **Affected screens** | E10, E20 |
| **Evidence** | The type exists in `NotificationType`, in the push priority map and in the client catalogue, but no API code creates it (checked `bookings.sweeper.ts`, the seat ledger and `notifications/`). J2 in NAVIGATION_AND_USER_JOURNEYS expects it. |
| **Effect** | Explorers get no reminder before an offer runs out. The countdown on E10 is the only cue. |
| **Expected capability** | A reminder from the sweeper some time before `offerExpiresAt` (the lead time is your call). |
| **Interim** | The clients render it like the offer (localized title, deep link to E10) if it ever arrives. No "expiring" end state is claimed. |

### G-21: Safari can't keep a session on plain-HTTP localhost (Medium for local development; found in Phase 4)

| | |
|---|---|
| **Affected** | Every signed-in web screen in WebKit/Safari during local development. Not production (HTTPS). |
| **Evidence** | The API sets `__Host-sid` with `Secure; HttpOnly; SameSite=Lax`. Signing in through the UI on `http://localhost:3000` → API on `http://localhost:3012`: Chromium stores the cookie; Playwright's WebKit receives the same `Set-Cookie` and stores nothing, so the next request is unauthenticated and the "Session ended" dialog opens. Measured 2026-12-24 with a direct probe. |
| **Effect** | Local Safari testing of signed-in screens fails. The web suite's UI sign-in and J3 UI registration are skipped on WebKit for this reason; WebKit still runs every journey whose session comes from the API. |
| **Options (your decision)** | Serve the web app and the API over HTTPS locally (for example `next dev --experimental-https` plus a local certificate for the API), or a development-only cookie without `Secure`/`__Host-` (weakens parity with production; not recommended). |

### G-22: a verified club that needs a subscription has no next step (Product question; found in Phase 4)

| | |
|---|---|
| **Affected screens** | C09 publish, C03 |
| **Evidence** | After verification, publishing returns `SUBSCRIPTION_REQUIRED`, shown as "This needs an active club subscription." Only admins can set a subscription until a billing provider exists (Q-07). There is no in-app payment, plan or upgrade flow by design. |
| **Effect** | A real club sees the refusal and no way forward. |
| **Question for you** | What should that state say or link to: a contact address, a support page, or "Hobbi will contact you"? Nothing is added until you decide; no contact or billing flow is invented. |

### G-23: club report items carry no content preview (Low; found in Phase 4)

| | |
|---|---|
| **Affected screens** | C16 |
| **Evidence** | `ClubReportView` has the target's type and id, the reason, the reporter's details and the status, but not the content or (for a comment) its post. The admin view has `target` (`label`, `body`, `status`); the club view has nothing like it. |
| **Effect** | C16 links reported posts to E12. For a reported comment or story, staff decide from the reporter's details alone and must find the content themselves. |
| **Proposal** | Additive: a `target` summary on `ClubReportView` (body, author display name, and `postId` for comments), never the reporter. Needs your approval as a backend change (the FD-13 pattern). |

### G-15: native realtime is refused over WebSocket (High; found in Phase 3) — ✅ resolved 2026-12-24

**Resolved:** the gateway origin-checks only cookie handshakes (`test/realtime.e2e-spec.ts`). Native switched back to WebSocket with polling as the fallback.

| | |
|---|---|
| **Affected screens** | Every native realtime consumer: E18, E19, E20, C18, badges |
| **Evidence** | WEBSOCKET_EVENTS rejects a handshake with an `Origin` outside `CORS_ORIGINS` "whatever the credential". React Native's WebSocket sends an `Origin`. Reproduced on 2026-12-24 with `socket.io-client` and a valid native bearer token against the local API: no `Origin` → connected; `Origin: http://localhost:8081` or `http://localhost:3002` → `connect_error {code: UNAUTHORIZED}`. On the simulators this produced a reconnect-and-refresh loop until the refresh endpoint answered 429 (now fixed on the client). |
| **Effect** | Native realtime can't use the WebSocket transport. |
| **Expected capability** | Apply the Origin check only to cookie-authenticated handshakes. A bearer token isn't an ambient credential, so cross-site WebSocket hijacking doesn't apply to it. The other option is to allowlist the native origins explicitly. |
| **Interim (in place)** | Native uses the Socket.IO long-polling transport (`transports: ['polling']`), whose XHR requests send no `Origin`. It was verified to connect and receive `unread.counts`. It uses more requests than a WebSocket and needs re-measuring before production. No header is spoofed. |

### G-14: the API dev script serves no CORS headers (High for local development; found in Phase 3) — ✅ resolved 2026-12-24

**Resolved:** `validateEnv` validates the environment but returns the raw values, so list variables survive into `process.env`. Regression test: `src/common/config/app-config.providers.spec.ts`, which fails against the old code.

| | |
|---|---|
| **Affected** | Every web flow during local development |
| **Evidence** | `pnpm --filter api dev` (`PORT=3002 nest start --watch`) answers `OPTIONS` preflights with 404 and sends no `Access-Control-*` or `Vary: Origin` headers. Its CSRF trusted-origin list behaves as if empty, so a browser sign-in from `http://localhost:3000` gets `403 CSRF_REJECTED`. The same compiled `dist/main.js` started with `node --env-file=.env dist/main.js` sends correct CORS headers and accepts the trusted origin. The API's own CORS e2e test passes, because it builds the app differently. `.env` parses to `CORS_ORIGINS=["http://localhost:3000"]`. |
| **Root cause (confirmed)** | `ConfigModule.forRoot({ validate })` writes the *validated* values back to `process.env`, and `@nestjs/config`'s `assignVariablesToProcess` copies only strings, numbers and booleans. `parseEnv` turns `CORS_ORIGINS` into an **array**, so it is dropped. The `AppConfig` factory (`app-config.module.ts`) then calls `parseEnv(process.env)` again and gets `[]`. With `node --env-file=.env` the raw string is already in `process.env`, so it works. The e2e tests and production inject real variables, so they are unaffected. |
| **Effect** | `pnpm --filter api dev` (and so the root `pnpm dev`) can't serve the web app: no CORS, no trusted CSRF origins, and the browser Socket.IO origin check fails. |
| **Proposed fix (needs approval, backend)** | Build `AppConfig` from the object `ConfigModule` validated (for example `ConfigService` with `validate` results, or `parseEnv` on the original input) instead of re-parsing `process.env`. Another option is to start the dev script with `node --env-file-if-exists=.env`. Add a test that boots without preloaded variables. |
| **Interim** | LOCAL_DEVELOPMENT §5 runs the built API with `node --env-file=.env dist/main.js`. |

## Platform and configuration gaps (frontend-owned, listed for visibility)

| ID | Gap | Affected | Proposal |
|---|---|---|---|
| G-09 | Password-reset and invitation links point to web routes (`PASSWORD_RESET_URL`, `CLUB_INVITATION_URL`). Native has no universal or app links. | A05, A07 on native | Phase 3: the web routes work on phones. Later, with your approval: associated domains (iOS) and verified app links (Android), served by `apps/web` on the production domain. That needs the production domain and an app identity (FD-08). |
| G-12 | Push delivery needs Q-11 credentials, `PUSH_TRANSPORT=expo` and a development build. Expo Go has no remote push in SDK 58. | E30 | Not built yet (Phase 4). It stays **blocked** until push is configured and tested on a device. |
| G-13 | Changing RTL at runtime on native needs `Updates.reloadAsync()`, which doesn't work in Expo Go. | Language switch (N) | **Verified in Phase 3:** in Expo Go, `forceRTL` doesn't take effect, even after a reload. The app reloads once, then shows Arabic text in a left-to-right layout with a "restart the app" notice. The reload loop this caused was fixed. Full RTL layout QA needs a development build (blocked by FD-08). |
| G-16 ✅ resolved 2026-12-24: the `@formatjs` polyfills load in `src/lib/intl-polyfills.ts` (only where Intl is missing; en and ar data plus the golden timezones), verified on iOS 26.5 Expo Go. | Hermes in Expo Go SDK 58 ships without `Intl.DateTimeFormat` or `Intl.RelativeTimeFormat` ("undefined cannot be used as a constructor"). It probably lacks `Intl.PluralRules` too. | Every native date, time, relative-time and plural label | Phase 3 has guarded fallbacks (an unambiguous `YYYY-MM-DD HH:mm`). **Before the date-heavy Phase 4 screens:** check a development build. If Intl is still missing, add the `@formatjs/intl-*` polyfills (needs dependency approval). |

## Design and asset gaps (need your approval; see FRONTEND_ARCHITECTURE §6)

| ID | Gap | Proposal |
|---|---|---|
| D-G1 | `tokens.json` has 8 category colours. The API seeds 12 slugs, and only some names match. | Map arts → `arts-crafts`, gaming → `games`, wellness → `fitness`, workshops → `learning`; music, social, sports and outdoors match. **Propose 4 new pairs** for `dance`, `food-drink`, `technology` and `volunteering`. |
| D-G2 | No dark palette, spacing scale, font weights, line heights, z-index, opacity or glass material tokens. | A proposed extension, previewed in the prototype. |
| D-G3 | No illustration or photography set. | Category covers are drawn procedurally from the logo's arch-and-dot geometry in category colours. No stock or third-party artwork. |
| D-G4 | UX law 7 mentions "the yellow Pro highlight … to promote Club Pro". That conflicts with the single-Pro-plan rule (no upsell). | Drop the rule. Yellow stays reserved for **Pending**. |
| D-G5 | UX law 4 lists a **Completed** booking state. The backend has `pending/approved/rejected/cancelled/expired` and records attendance separately. | The backend wins. "Attended" is shown from `attendance` together with the session `completed`. |
| D-G6 | `apps/mobile/app.json` is still the Expo template: name and slug `mobile`, scheme `mobile`, blue splash, template icons, no bundle identifiers. | Replace them with the Hobbi identity and icons from `design/brand`. The slug, scheme and bundle ids need your decision (FD-08). |
