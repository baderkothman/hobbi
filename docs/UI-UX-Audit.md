# Hobbi UI/UX Audit

Status: **Draft for review**, 2026-12-26. This is phase 1 of the research-driven UX enhancement. No application code was changed.

## 1. Scope and evidence

| Item | Value |
|---|---|
| Benchmark | *Hobbi UX/UI Research Report* (`deep-research-report (2).md`). The report says it is "a product-informed benchmark and proposed target UX, not an audit". Every recommendation was checked against the code below before it was accepted. The report is **not in the repo** yet; "Report §" references point to its section headings. Save it under `docs/` if it should be versioned. |
| Evidence used | Source code at `c0f9066` (`main`): `apps/web` (Next.js 16), `apps/mobile` (Expo SDK 58), `apps/api` (NestJS), `packages/*`. Repo docs: `BUSINESS_RULES.md`, `DECISIONS.md` (FD-01 to FD-14), `NAVIGATION_AND_USER_JOURNEYS.md`, `LIQUID_GLASS_CAPABILITY_MATRIX.md`, `FRONTEND_API_GAPS.md`, `FRONTEND_TEST_RESULTS.md`. |
| Evidence **not** available | Analytics, session recordings, user research, support tickets. No running UI was inspected in this phase, so rendered contrast, focus order, screen-reader output, Dynamic Type and real-device behaviour are **Not verified**. |
| Sampled | Explorer discovery, activity detail, booking, waitlist offer, ticket; club dashboard, requests, session roster/check-in; admin report case; navigation shells; design tokens; status badge; location; offline behaviour. |
| Not reviewed | Community feed and stories, messaging threads, notification centre grouping, review flow, club campaigns/analytics/exports pages, admin verification and audit-log screens. They are not assessed here; listing them is not a judgement. |

**Labels.** *Confirmed* = verified in code, with a `file:line` reference. *Improvement* = the code works, and the report or platform guidance suggests a better pattern. *Hypothesis* = needs a product decision or user evidence.
**Severity** (from the ui-ux-intelligence audit workflow): Critical, High, Medium, Low.

## 2. Already meets the report

These need no rebuild. They should be preserved and reused.

| # | Report recommendation | Where Hobbi already does it |
|---|---|---|
| M1 | Server-authoritative states, not inferred ones | Separate DB enums for booking, waitlist and attendance (`apps/api/src/database/schema/enums.ts:61-65`), with state machines in `BUSINESS_RULES.md` §4–5 and every change logged in `booking_events` (BR-BKG-11). Waitlist acceptance is decided on the server (BR-WL-5: "An expired offer cannot be accepted, even before the sweep has run"). |
| M2 | Status never by colour alone | `apps/web/src/components/status-badge.tsx:18-25`: each tone has its own icon shape plus a text label. |
| M3 | Absolute expiry next to every countdown | Mobile `apps/mobile/src/app/(app)/waitlist/[entryId].tsx:119-122` (`accessibilityRole="timer"` plus "Offer ends {time}"); web `waitlist/[entryId]/page.tsx`; bookings list `(tabs)/bookings/index.tsx:141-143`. |
| M4 | Contextual, coarse location | Asked only when "Near me" is tapped (`apps/mobile/src/lib/location.ts:3-10`); rounded to ~1 km (web `discover/page.tsx:62`). |
| M5 | Cancellation shows its consequence | "Your seat is released and offered to the waitlist." (`apps/mobile/src/i18n/features.ts:122`); a club cancellation asks for a reason (BR-BKG-7). |
| M6 | Shareable filters | Web filters live in the URL (`discover/page.tsx:47-60`). |
| M7 | Role-specific shells; admin is web-only | `NAVIGATION_AND_USER_JOURNEYS.md` §2; FD-03. Club web sidebar is grouped Operate / Community / Grow / Club. |
| M8 | Sparse, opaque, sunlight-readable ticket with a text fallback | `booking/[bookingId]/ticket.tsx:22-37`: opaque card, QR plus the human-readable code plus the holder's name (FD-05, FD-11). |
| M9 | Logical CSS for RTL | 86 logical utilities (`ms-`, `pe-`, `start-`…) against 14 physical ones in `apps/web/src`; mirrored chevrons (`rtl:-scale-x-100`); `<bdi>` around user content in cards (`kit.tsx:383-385`). |
| M10 | Shared state presentation | One `StatusBadge` per domain, with tones from `@hobbi/design-tokens` (`statusTone`). |
| M11 | Liquid Glass with accessibility fallbacks | Approved capability matrix: system glass on iOS 26, blur or opaque fallbacks elsewhere, an in-app "Reduce transparency" switch (FD-10), `prefers-reduced-motion`. |

## 3. Findings by journey

### 3.1 Explorer: discover → detail → request

| ID | Finding | Label | Severity | Evidence | User consequence | Report § |
|---|---|---|---|---|---|---|
| **F1** | **Activity detail and cards ignore the viewer's own booking and waitlist state.** The primary action is chosen only from `availableSeats`. Someone with a `pending` or `approved` booking still sees **Request a spot** (or **Join waitlist** when full). The API rejects the second request (BR-BKG-4), and the error is the first sign they already have one. `ActivitySessionView` has no viewer field. | Confirmed | **High** | `packages/types/src/openapi.ts:6217-6229`; web `activities/[activityId]/activity-view.tsx:50,98-106`; mobile `activity/[activityId].tsx:111-125` | Users can't tell where they stand from the place they are most likely to look. This invites duplicate requests and errors and makes approval hard to find. | Activity detail CTA table; "single canonical booking-state model" |
| F2 | Activity cards show seats and price but not the viewer's state, and only the city rather than distance (even when "Near me" is on). | Confirmed | Medium | `apps/web/src/components/kit.tsx:365-410` | Scanning results doesn't show "you're already going" or "you're on the waitlist". | Discovery: recommended card contents |
| F3 | **No alternative when location is refused.** On mobile, a refusal returns `null`, and the only message points to OS Settings. Neither platform offers "choose an area instead". The search API accepts only `lat`/`lng`/`radiusKm` (no city parameter). The profile already stores an area (BR-DSC-5 uses it). | Confirmed | Medium | `apps/mobile/src/lib/location.ts:10-11`; `apps/mobile/src/i18n/features.ts:60`; web `discover/page.tsx:105-120` | Dead end for privacy-conscious users and for desktop users without geolocation. | Onboarding and location; quick win "manual location" |
| F4 | **Applied filters aren't summarised, and sort isn't exposed.** The active category can scroll off-screen in the horizontal chip row. "Free", "Available" and "Near me" are behind "More filters". The API supports `sort=soonest|distance`, but neither app offers it. | Confirmed | Medium | web `discover/page.tsx:155-171`; mobile `(tabs)/discover/index.tsx:100-118`; API `discovery.searchActivities` params | Harder to see why results are narrow and to undo one constraint. | Filters: applied chips, sort |
| F5 | The "Verified" mark isn't explained: an icon plus the word, with no "what was checked". | Confirmed | Medium | `apps/web/src/components/kit.tsx:328-336` | Trust signal without meaning. | Activity detail and trust; quick win "Why verified?" |
| F6 | No map view on either platform, and no map dependency is installed. | Confirmed (absence) | Low (Hypothesis) | no `maps` / `leaflet` / `maplibre` package | Only matters if users plan by geography; unvalidated. | Discovery, search, filters and map |

### 3.2 Explorer: approved → ticket → check-in → review

| ID | Finding | Label | Severity | Evidence | User consequence | Report § |
|---|---|---|---|---|---|---|
| **F7** | **Tickets aren't available offline.** The ticket is a plain network query, nothing is persisted, and no network-state detection exists anywhere in either app. | Confirmed | **High** | `booking/[bookingId]/ticket.tsx:19`; no `NetInfo`, `expo-network` or `persistQueryClient` in `apps/mobile/src` | At a gym basement or outdoor venue the ticket can fail to load at the moment of entry. | QR ticket and check-in; "Do not make connectivity a prerequisite" |
| F8 | After approval, nothing in the app points to the ticket for an upcoming session (no "next up" card at the top of Bookings or Discover). | Improvement | Medium | `(tabs)/bookings/index.tsx` (list only) | Users must find the right booking. | "QR ticket should become a prominent contextual card" |

### 3.3 Waitlist and timed offers

| ID | Finding | Label | Severity | Evidence | Report § |
|---|---|---|---|---|---|
| — | Offer screen, countdown with absolute time, accept/decline and server validity already meet the report (M1, M3). | Meets | — | see M3 | Waitlists and expiring offers |
| F9 | The offer isn't reflected on the activity detail page (same root cause as F1). | Confirmed | Medium | as F1 | "The active offer should appear in at least three places" |

### 3.4 Club operations

| ID | Finding | Label | Severity | Evidence | User consequence | Report § |
|---|---|---|---|---|---|---|
| **F10** | **Check-in is typed-code entry only.** There is no name lookup, no live "checked in / expected" count, no undo, no camera scan (deferred by FD-11) and no offline queue. The API already answers idempotently (`alreadyCheckedIn`), which a sync queue can build on. | Confirmed | **High** | `session/[sessionId]/index.tsx:47-80` | Typing a 26-character base32 code per guest at the door is slow and error-prone, and a guest without a phone has no path. | QR ticket and check-in (scan mode) |
| F11 | **No "Today" view for clubs on mobile.** The mobile club dashboard shows analytics; today's sessions aren't listed anywhere. No API endpoint lists a club's sessions by date (`/v1/clubs/{clubId}/…` has activities, bookings, dashboard, but no sessions). | Confirmed | Medium | `(tabs)/dashboard/index.tsx:147-160`; endpoint list in `openapi.ts` | Day-of work takes several taps per session. | Club architecture (mobile "Today") |
| F12 | **Requests are approved one at a time**, with no multi-select and no capacity guard for batches. The web app has no shadcn `table` component. | Confirmed | Medium | web `club/[clubId]/bookings/page.tsx:89`; `apps/web/src/components/ui/` | Clearing many requests is slow. | Booking, attendance and member management |
| F13 | The club dashboard pending count shows "20+" because lists carry no totals (G-04; FD-13 kept this interim UX). | Confirmed (known) | Low | `club/[clubId]/page.tsx` header comment | Imprecise backlog signal. | Club overview |
| F14 | No club-wide session calendar on web; sessions are reached through each activity. | Confirmed (absence) | Medium | route list: only `activities/[activityId]/schedule` | Hard to see the week across activities. | Activity creation and recurring sessions |

### 3.5 Admin

| ID | Finding | Label | Severity | Evidence | Report § |
|---|---|---|---|---|---|
| F15 | Report queue → separate detail page. There is no split view, no case age in the queue, and no assignee. The decision is dismiss, or remove (optionally suspending the author), with a reason. | Confirmed | Medium | `admin/reports/[reportId]/page.tsx` (AD12); `admin/reports/page.tsx` | Admin operations |
| F16 | Only whole-account (`user_status=suspended`) and whole-club (`club_status=suspended`) restrictions exist. "Club publishing restriction" or "community restriction" would be new domain rules. | Confirmed (absence) | — (Hypothesis) | `enums.ts:5,28` | Admin operations (suspension scope) |

### 3.6 Cross-cutting

| ID | Finding | Label | Severity | Evidence |
|---|---|---|---|---|
| F17 | **Docs disagree with code** on the Explorer tab order (code: Discover, Community, Bookings, Messages, Profile; doc: Discover, Bookings, Community…) and on club tab 5 (code: Settings; doc: More). | Confirmed | Low | `(tabs)/_layout.tsx:9-12`; `NAVIGATION_AND_USER_JOURNEYS.md:21-23` |
| F18 | No automated accessibility checks: no axe in the 22 Playwright specs. | Confirmed | Medium | `apps/web/e2e/*` |
| F19 | 14 physical-direction utilities remain on web. Some may be intentional (e.g. the sheet side switches by `dir`); each needs review. | Improvement | Low | grep `ml-/mr-/pl-/pr-/left-/right-/text-left/text-right` in `apps/web/src` |
| F20 | No offline or connection banner on native. *Corrected during implementation:* the web app already had one (`OfflineBanner` in `apps/web/src/components/states.tsx`); a truncated search hid it. | Confirmed (native only) | Medium | no network listener in `apps/mobile` |

## 4. Report recommendations not adopted as written

| Report item | Decision | Reason |
|---|---|---|
| Free and Paid club tiers; upgrade prompts on Analytics; "Free → paid conversion" metric | **Rejected** | Every Hobbi club is Pro (product rule). BR-SUB-1: until a billing provider exists, only an admin changes subscription status, so there's no self-serve upgrade either. An inactive subscription shows a neutral "Subscription inactive. Contact Hobbi" state. |
| One combined status enum (`OFFERED`, `CHECKED_IN`, `NO_SHOW`…) | **Adapted** | The DB keeps separate booking, waitlist and attendance machines (M1), and FD-12 says "Attended" comes from attendance data. We add a **derived read field** (`viewer`) instead of a new enum. |
| "Show X results" on the filter sheet | **Needs decision** | Lists are cursor-paginated without totals (G-04). Option A: "Show results" without a number. Option B: a count endpoint (extra geo query cost). |
| Map view | **Needs decision** | New dependency (and an API key on Android) for an unvalidated need. A list stays the accessible equivalent either way. |
| Rename tabs to Explore · Activities · Community · Inbox · Profile | **Needs decision** | Hobbi already has the same five destinations. "Activities" and "Inbox" already name *club* tabs (`(tabs)/activities`, `(tabs)/inbox`), so reusing them for explorers blurs the role split. A rename also touches i18n keys and Playwright and Maestro selectors. |
| Scoped restrictions (publishing-only, community-only) | **Out of scope unless approved** | New backend rules (F16). |
| Filters for skill level, language and accessibility | **Not adopted now** | No such activity metadata exists. The report itself says not to expose sparse filters. |
| Rotating QR codes | **Not adopted** | The report agrees: a static, cached code is more robust offline. |

## 5. Verdict

Hobbi's domain model is stronger than the report assumes: explicit server state machines, honest status badges, accessible countdowns and contextual location are already in place. The highest-value gaps are presentation and venue reliability:

1. **F1/F2/F9:** surfaces don't show *your* state.
2. **F7/F10:** ticket and check-in depend on connectivity and typing.
3. **F11/F12:** day-of club work isn't optimised.

None of these needs a new design language. Prioritised fixes are in [UI-UX-Improvement-Plan.md](UI-UX-Improvement-Plan.md).
