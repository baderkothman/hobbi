# Hobbi UI/UX Improvement Plan

Status: **Approved with the default decisions and implemented**, 2026-12-26 (see [UI-UX-Changelog.md](UI-UX-Changelog.md)). Built on [UI-UX-Audit.md](UI-UX-Audit.md) (finding IDs F1–F20, already-met items M1–M11). Prototype: [prototypes/hobbi-ux-direction.html](prototypes/hobbi-ux-direction.html).

Nothing below is implemented yet. Major visual and navigation changes wait for approval (brief §9).

## 1. Principles carried into every slice

1. **One state, one next action.** Every surface that involves a booking shows one status badge (the existing `StatusBadge`) and at most one primary action, derived from server state, never inferred on the client. *Report: "Status before decoration".*
2. **Venue-grade reliability.** Anything used at the door (ticket, roster, check-in) works without a connection and says so.
3. **Keep the existing system.** Brand tokens, Hobbi glass (chrome, sheets and floating bars only), the opaque ticket (FD-05) and shadcn on web are unchanged. New components extend `kit.tsx` and `components/ui`; there is no parallel kit.
4. **Pro-only business model.** No free tier, upsell or self-serve billing (BR-SUB-1/2).
5. **Bilingual parity.** Every new string ships in `en` and `ar`. Mixed-direction strings (Arabic club name plus Latin code, phone or time) use `<bdi>` or `writingDirection`.

## 2. Prioritised slices

Effort: S ≤ 1 day, M 2–4 days, L ≥ 1 week. Each slice is a vertical, reversible change with its own tests.

### P0: Foundation (needed by most of what follows)

| # | Slice | Fixes | Effort | Backend? | Acceptance criteria |
|---|---|---|---|---|---|
| **P0.1** | **`viewer` participation on sessions.** Additive, nullable field `{ bookingId, bookingStatus, waitlistEntryId, waitlistStatus, offerExpiresAt, attended }`, for an authenticated explorer only (anonymous callers and clubs get `null`). Where it goes is decision **D6a**. **(b, recommended):** only on `GET /v1/activities/{activityId}/sessions` (detail page); card chips come from one batch read, `GET /v1/me/participation?sessionIds=…`, so `/v1/activities` search results stay identical for everyone and cacheable (the report: "Explore results should be cacheable independently of personalized booking state"). **(a):** also on `ActivitySummary.nextSession`, which is simpler for clients but makes search responses per-user, including the endpoint behind the server-rendered public pages. | F1, F2, F9 | M | **Yes**: one batched query per page (no N+1), `openapi:generate`, `openapi:check` | Unit tests for every combination; e2e: request, then reload the detail page, which shows **Pending approval** instead of **Request a spot**. |
| **P0.2** | **`participationAction(session, viewer)`**: one pure function in `@hobbi/api-client` that maps state to `{ badge, primaryAction, secondary }`, shared by web and native. | F1 | S | No | Table-driven unit test covering the report's CTA table, adapted (below). |

CTA mapping, adapted from the report's table to Hobbi's real states:

| Server state | Badge | Primary action | Secondary |
|---|---|---|---|
| no viewer, seats > 0 | — | **Request a spot** | — |
| no viewer, seats = 0 | Full | **Join waitlist** | — |
| booking `pending` | Pending approval (yellow, FD-12) | **View request** | Cancel request |
| booking `approved`, upcoming | Approved | **View ticket** | Add to calendar · Cancel |
| waitlist `waiting` | On the waitlist (#position) | **View waitlist** | Leave |
| waitlist `offered` | Spot offered (until {absolute time}) | **Accept spot** | Decline |
| booking `approved`, attended | Attended | **Write a review** | — |
| booking `rejected` / `cancelled` / `expired` | that status | **Request again** (if seats) or **Join waitlist** | Why? (reason, if any) |

### P1: Explorer quick wins (after P0)

| # | Slice | Fixes | Effort | Backend? | Notes |
|---|---|---|---|---|---|
| P1.1 | Detail CTA bar and activity cards use P0.2. The card gets a compact state chip ("Going", "Pending", "Offer ends 18:40") and distance when "Near me" is active. | F1, F2, F9 | M | No | Mobile keeps the bottom glass action bar; web keeps the sticky side panel. |
| P1.2 | **"Choose an area instead."** Shown when location is refused or unavailable, and always as a secondary option. Options: *Use my profile area* (already stored) or a curated list of launch cities with centroid coordinates in `packages/validation`. | F3 | S | No (uses existing `lat/lng/radiusKm`) | No geocoding service. A free-text search is a later option. |
| P1.3 | **Applied-filter row and sort.** Removable chips for every active filter ("Weekend ×", "Free ×", "Near Beirut ×", "Clear all") above the results; a sort control (Soonest / Nearest) when a location is set. Mobile: "Filters" opens a sheet with a **Show results** button (no count; see Decision D3). | F4 | S–M | No | Chips are real buttons, with "Remove filter: Weekend" as the accessible name. |
| P1.4 | **"Why verified?"** The Verified mark becomes a button that opens a popover (web) or sheet (native): "Hobbi reviewed this club's identity and documents on {date}." Wording is tied to the real process (verification requests with documents, BR §13). | F5 | S | Maybe (verified date is in `verification_requests`; expose `verifiedAt` additively if absent) | |
| P1.5 | **Next-up card.** At the top of Bookings (and Discover when signed in): the nearest approved session within 48 h with **View ticket**, or an active offer with its absolute expiry. | F8 | S | No (uses `/v1/me/bookings` + waitlist entries) | |
| P1.6 | Empty-state copy pass: each empty list says what fills it and offers the action (Bookings → Discover; club Activities → Create; Requests → "Requests appear here when someone asks for a spot"). | — | S | No | Uses the existing `EmptyBlock`/`Empty`. |

### P2: Venue reliability

| # | Slice | Fixes | Effort | Backend? | Notes |
|---|---|---|---|---|---|
| P2.1 | **Offline ticket.** Approved, upcoming tickets (next 14 days) are cached on device. The ticket screen shows "Available offline · updated {time}" and still opens with no network. A cancelled booking removes its ticket on the next sync. | F7 | M | No | Storage: `expo-secure-store` (the ticket code is a 128-bit bearer secret, so not AsyncStorage). Network state: `expo-network`. **Decision D4.** |
| P2.2 | **Connection banner.** A small, non-blocking "Offline. Showing saved data" strip on both platforms; cached content stays visible. | F20 | S | No | `aria-live="polite"` / `accessibilityLiveRegion`. |
| P2.3 | **Check-in v2 (roster).** Live "12 of 18 checked in" count; name search over the roster (no code needed); per-row **Check in** and **Undo** (sets attendance back, using the existing `PUT /attendance`); clear result states: *Checked in*, *Already checked in at 18:02*, *Not on this session*, *Booking cancelled*. | F10 | M | No | Works today with manual entry (FD-11). |
| P2.4 | **Camera scan mode.** A full-screen scanner with a large target, haptic and spoken result, and the P2.3 result states. Manual lookup stays one tap away. | F10 | M | No | `expo-camera` barcode scanning. **Decision D5** (lifts FD-11's "later"). |
| P2.5 | **Offline check-in queue.** The roster is cached when the session opens; offline scans validate against the cached ticket list and queue with a client operation ID. The banner reads "Offline · 3 check-ins waiting to sync"; on reconnect the queue replays, and duplicates come back as `alreadyCheckedIn` (already idempotent). | F10 | L | **Small**: accept an optional idempotency key on `POST /check-ins` and return the original time for duplicates | Conflicts between two offline devices appear as "Already checked in (by another device at 18:02)". |

### P3: Club operations

| # | Slice | Fixes | Effort | Backend? |
|---|---|---|---|---|
| P3.1 | **`GET /v1/clubs/{clubId}/sessions?from&to`**, cursor-paginated, with `capacity`, `availableSeats`, `pendingCount` and `checkedInCount`. | F11, F14 | M | **Yes** (additive, `bookings.manage` or `activities.manage`) |
| P3.2 | **Mobile "Today"** at the top of the club Dashboard tab: today's and tomorrow's sessions with fill, pending count, and **Check in** / **Message attendees** / **Change capacity** / **Cancel session** actions. Analytics move below. | F11 | M | uses P3.1 |
| P3.3 | **Web requests: batch decisions.** Select several pending requests and approve or reject them together; failures are reported. *Corrected during implementation:* no capacity guard is needed, because a pending request already holds its seat (BR-BKG-2) and approving never overfills a session. The existing request cards stay (notes, phone rule, per-request actions) instead of a table. | F12 | M | No (sequential approvals) |
| P3.4 | **Web session calendar**: week view across all activities, built on P3.1; click a session to open its roster. | F14 | M | uses P3.1 |
| P3.5 | Exact pending count on the dashboard (replaces "20+"). **Asks to revisit FD-13**, which kept G-04's interim UX. | F13 | S | Small: count in `/dashboard` (G-04) |

### P4: Admin

| # | Slice | Fixes | Effort | Backend? |
|---|---|---|---|---|
| P4.1 | **Case workspace**: queue and case side by side on ≥1280 px (list stays on narrower screens); age column ("3 h", "2 d", older than 48 h highlighted); case header (status, age, target type); evidence; prior reports on the same target; decision with required reason; audit timeline for the case. | F15 | M | Maybe: prior reports for the target, if not already filterable |
| P4.2 | Suspension dialog states the scope in words ("Suspends the account: they can't sign in, book or post") and requires a reason. | F15/F16 | S | No |

### P5: Cross-cutting

| # | Slice | Fixes | Effort |
|---|---|---|---|
| P5.1 | Add `@axe-core/playwright` to the foundation, booking and admin specs (serious and critical violations fail CI). | F18 | S |
| P5.2 | Review the 14 physical-direction utilities; replace those that aren't intentional. | F19 | S |
| P5.3 | Fix the navigation doc to match the code (or the decided rename). | F17 | S |
| P5.4 | Mixed-direction QA set from the report (Arabic name plus email, phone, ticket code, time) added to the dev gallery (`/dev/gallery`) for visual checks. | — | S |

## 3. Decisions needed from you

| ID | Decision | Recommendation |
|---|---|---|
| **D1** | Approve the design direction shown in the prototype? | — |
| **D2** | Rename Explorer tabs to the report's **Explore · Activities · Community · Inbox · Profile**? | **Keep the destinations; don't rename to "Activities" or "Inbox"**, because those words already name club tabs. If you want the change, use **Explore** (for Discover) and **My bookings**. Also fix the doc/code order mismatch (F17): suggested order is Discover · Bookings · Community · Messages · Profile, which puts the lifecycle tab second. |
| **D3** | Filter sheet: **"Show results"** without a number, or add a count endpoint for "Show 24 results"? | Start without a number (no backend cost). |
| **D4** | Offline tickets with `expo-secure-store` + `expo-network` (both Expo modules, included in Expo Go)? | Yes. |
| **D5** | Camera scanning now (`expo-camera`, lifting FD-11's "later")? | Yes, after P2.3. Manual lookup stays. |
| **D6** | Additive API work: P0.1 `viewer`, P3.1 club sessions, P2.5 idempotency key, P3.5 count (revisits FD-13), possibly `verifiedAt`. | Approve P0.1 and P3.1 first. |
| **D6a** | Where `viewer` lives: (a) on search results too, or (b) on the detail endpoint plus a `/v1/me/participation` batch read. | **(b)**: keeps search and public pages cacheable. |
| **D7** | Map view (new dependency; an API key on Android)? | Defer until analytics show area-based planning. |
| **D8** | Scoped restrictions (publishing-only, community-only)? | Out of scope for this pass. |
| **D9** | Add axe checks to CI? | Yes. |

## 4. Rollout, testing and rollback

- **Order:** P0 → P1 → P2.1–P2.3 → P3.1–P3.3 → P4.1 → the rest. Each slice is its own commit with tests; no flag is needed for presentation-only slices.
- **Backend slices** are additive (new nullable fields, a new endpoint). Rollback means reverting the client and leaving the field unused. No destructive migration.
- **Tests per slice:** unit (`participationAction`, offline cache expiry, queue replay); API e2e (`pnpm --filter api test:e2e`); Playwright on `chromium-desktop`, `chromium-mobile` and `webkit-desktop`, in EN and AR; Maestro journeys on the iOS and Android simulators via Expo Go. Results go into `docs/FRONTEND_TEST_RESULTS.md` and the final `UI-UX-Test-Report.md`.
- **Measure** (from the report's framework, for features we build): % of approved users who open their ticket within 24 h; detail → request conversion; median request → decision time; check-in time per guest; manual-lookup rate; offline scan sync failures. These need an analytics pipeline that doesn't exist yet, so they're listed as follow-up, not as acceptance criteria.

## 5. Not in this plan

Free or paid tiers, maps (D7), scoped restrictions (D8), skill, language and accessibility filters (no metadata), community feed and messaging redesign (not audited), and campaign or analytics redesign (not audited). These can follow once the audit is extended to those surfaces.
