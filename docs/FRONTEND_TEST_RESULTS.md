# Frontend Test Results

Phase 3 (foundation) and the start of Phase 4, 2026-12-24, branch `feat/frontend-foundation`. Every result below was run against the **real local API** (`node --env-file=.env dist/main.js`, PostgreSQL 17 and MinIO in Docker). There are no mocks; the only fixtures are the isolated component galleries. Untested areas are listed at the end and are **not** claimed as working.

## The Hobbi prototype applied (FD-16, FD-17), 2026-12-30 — latest

Branch `feat/prototype-ui`. Changes are in `UI-UX-Changelog.md`. Everything ran against the isolated e2e API (port 3012, `hobbi_e2e`), which applied migration `0016_ticket_code_per_session`. Each slice was checked before the next one started.

| Check | Result |
|---|---|
| `pnpm typecheck` (13 tasks) | ✅ pass |
| `pnpm lint` (8 tasks) | ✅ 0 errors (the 4 known API warnings) |
| `pnpm test` (10 tasks) | ✅ pass. Design tokens 13 tests, now with the blue pair; API unit tests 66, including the new `ticket-code.spec.ts` (alphabet, length, every character drawn, normalising) |
| `pnpm --filter api test:e2e` | ✅ 278 passed. Check-in accepts a hyphen or space in the code, any case, and a 26-character code issued before FD-17 |
| `pnpm openapi:generate` | ✅ the only contract change is the `CheckInRequest` pattern and example. `pnpm openapi:check` reports drift until the regenerated files are committed, which is expected |
| `node scripts/check-screen-matrix.mjs` | ✅ 195 of 195 mapped |
| Web Playwright, all three projects, production build | ✅ after slice 1 (tokens): 160 passed, 8 known skips, 0 failed. After slices 2 and 3: 160 passed. After the final fixes (C03, C10, C11, Nearest order): 159 passed and 1 failed, `ux-enhancements` batch approval on WebKit, which failed 5 of 5 times when repeated. Axe measured the success toast mid-fade (`#cfd1cf` on `#f6f7f5`, ratio 1.42); at full opacity it is ink on white. The test now waits for the toast's opacity to reach 1 before the same full axe check; after that, 5 of 5 passed on WebKit, and `ux-enhancements` and `location` passed on all three projects (15 of 15). `foundation.spec.ts` now expects the new dark ground and both inks |
| Maestro iOS after slice 2 | ✅ `j1` (a new 8-character code shown, then typed at check-in) and `offline` |
| Maestro iOS on the final code | ✅ `club`, `j4`, `j1` (searches Discover and opens the activity from the agenda row), `profile` (Discover's Find clubs link) and `offline`. After the last fix to the phone agenda row (`Link asChild` dropped its row style, so the time, details and chevron stacked), `j1` and `profile` passed again |
| Maestro `location` | ❌ fails at E23, the step after Near me: "Set to your approximate location" is not visible after "Use my location". It fails the same way with this branch's mobile changes stashed (PR #2 code), so it predates this work; it last passed on 2026-12-26. The Near me half on Discover passes. Not investigated. |
| Screens, after | ✅ Web E01, E03, E07, E08, E09, C03, C07, C10, C11 and C27 at 1280 and 390 px (after the token change, so no web "before" set), with a temporary seeding spec deleted before the suite ran. Phone E01 (agenda), E09, C07, C08, C10 and C11 in the simulator (dark appearance) |
| `npx expo-doctor` | ✅ 20 of 20 with the new font package |

Not run: Android, the other native flows (`j2`, `j3`, `j5`–`j8`, `club-extra`, `explorer-extra`, `club-shell`, `explorer-session`, `admin-web-only`, `gallery`, `rtl-language`, `arabic-dates`, `reviews`), and the new screens in Arabic or, on the phone, in light appearance. The Nearest sort order was checked by reading the code and by `location.spec.ts`, which checks that rows are visible but not their order. No independent security review of the shorter ticket codes was done (see FD-17).

## Stitch screens one by one (web and mobile), 2026-12-29 to 2026-12-30

Branch `feat/stitch-screens`. Every screen named below the next heading as "not yet compared one by one" has now been compared with its Stitch design and rebuilt: web on 2026-12-29 (E03, C10, C03, C08, AD09, AD10, E24, E18/E19, C18), and mobile on 2026-12-30 (E09, C10, C11, C07, C08), using before and after captures in the iOS simulator (iPhone 17 Pro, iOS 26.5, Expo Go, dark appearance). Details are in `UI-UX-Changelog.md`. Everything ran against the isolated e2e API (`scripts/e2e-api.mjs`, port 3012, database `hobbi_e2e`).

| Check | Result |
|---|---|
| `pnpm typecheck` (13 tasks) | ✅ pass |
| `pnpm lint` (8 tasks) | ✅ 0 errors (the 4 known API warnings) |
| `node scripts/check-screen-matrix.mjs` | ✅ 195 of 195 mapped (E09 now lists `bookings.exportCalendarEvent`) |
| Web production build against the e2e API (`NEXT_PUBLIC_API_URL=http://localhost:3012 NEXT_PUBLIC_DEV_GALLERY=true pnpm build`) | ✅ pass |
| Web Playwright, all three projects (`chromium-desktop`, `chromium-mobile`, `webkit-desktop`) on the production build | ✅ **160 passed, 8 skipped, 0 failed** (5.2 min). The skips are the known ones: 4 WebKit Secure-cookie tests (G-21) and 4 login tests kept to `chromium-desktop` (rate limit). J7 (`journey-safety.spec.ts`) now looks for the message inside the thread (`getByTestId('thread')`), because on desktop the inbox pane beside it shows the same text as its preview. J4 passed with the duplicate status badge on C10 removed. |
| Maestro `club` (iOS) | ✅ pass (baseline before the mobile changes: ✅) |
| Maestro `j4` (iOS) | ✅ pass (baseline: ✅) |
| Maestro `j1` (iOS) | ✅ pass (baseline: ✅); rerun after the last ticket-card change: ✅ |
| Maestro `offline` (iOS), run last | ✅ pass. The first run failed: at offline start, the taller E09 card pushed the ticket code below the fold (`ticket-code` not visible). The card's spacing was tightened, the QR is capped at 200 pt, and the intro sentence hides once a ticket is open. The rerun passed, after `j1` passed again. |
| Maestro `explorer-extra` (iOS), run after `offline` with the API started again | ✅ pass. E08's calendar file moved into the shared `features/calendar.ts`; the share sheet still opens with `hobbi-booking.ics` |
| E09 Add to calendar (temporary Maestro flow, not in the repo) | ✅ the share sheet opens with `hobbi-booking.ics`. Directions was not tapped by any test: it hands off to Apple Maps |
| Mobile screens, before and after | ✅ E09, C10 (Pending, Approved), C11, C07 and C08 captured with a temporary seeding script and Maestro deep links (not in the repo); the C11 header was checked in J1's check-in screenshot (opened from C10) |

Not run: Maestro on Android, and every other native flow: `j2`, `j3`, `j5`–`j8`, `profile`, `club-extra`, `club-shell`, `explorer-session`, `admin-web-only`, `gallery`, `rtl-language`, `arabic-dates`, `location` and `reviews`. `j3` also uses C07 and C08 (`act-*`, `activity-save`, `club-activity`). Those IDs and the Drafts default are unchanged, and no flow matches a text this pass removed (checked by grep over `.maestro`), but `j3` was not run. Arabic was checked only by typecheck (each new string has an Arabic entry); the new mobile screens were not looked at in Arabic or in light appearance.

## Stitch redesign and Liquid Glass removal (FD-15), 2026-12-28

Branch `feat/stitch-redesign`. Designs: Stitch projects *Hobbi — Mobile Explorer Enhancements* (10 new mobile screens: A01–A03, E09, C03, C07, C08, C10, C11, C26) and *Hobbi — Web (Stitch redesign)* (12 desktop page types: P01, E01, E03, A02, E07, C03, C10, C08, AD09, AD10, E24, E18/E19). They were applied through the shared tokens and kits (every page). Page-level layout changes so far: web shell (top bar, phone tab bar, sidebar), Discover (E01), activity card grids (P01, E01, E06), tabs; mobile tab bar, auth (A01–A03 headers, A02), club dashboard and both settings screens (grouped lists). The other generated screens (web E03, C03 tiles, C10 table, C08, AD09/AD10, E24, E18/E19; mobile E09, C07, C08, C10, C11) were compared one by one afterwards; see the section above.

| Check | Result |
|---|---|
| `pnpm lint` (8 tasks) | ✅ 0 errors (4 pre-existing API warnings) |
| `pnpm typecheck` (13 tasks) | ✅ pass |
| `pnpm test` (10 tasks; design-tokens now asserts no glass/blur/material tokens) | ✅ pass |
| `pnpm --filter web build` | ✅ pass |
| `node scripts/check-screen-matrix.mjs` | ✅ 195 of 195 mapped |
| `npx expo-doctor` | ✅ 20/20 |
| iOS simulator (iPhone 17 Pro, iOS 26.5, Expo Go) | ✅ Explorer: solid tab bar and headers, Discover. Auth: Welcome and Sign in match A01/A02. Club: five club tabs (explorer tabs hidden); Dashboard (light and dark), Activities, Requests, Settings with grouped lists; Verification and New activity forms; error notice. Maestro switches tabs by name (`tapOn: Requests` etc.) after giving each JS tab its plain accessibility label |
| Web at 1280 px (dev server) | ✅ Light: Discover, Bookings, Settings, public home, club dashboard. Dark: Discover. Solid top bar and sidebar, no backdrop blur |
| Web Playwright suite | ⚠️ **Not run.** It needs port 3000, which another local project's container holds, and the e2e API with `E2E_PASSWORD`. The gallery and theme assertions were updated to the new palette and the solid-surface rule. |
| Maestro journeys | ⚠️ **Not run.** `gallery.yaml` now asserts the solid-surface gallery. |

Known: on iOS 26+ the system still draws its own back-button capsule, alerts and menus in glass (FD-15 limit). Next.js dev reports that the public home (`/[lang]`) fetches outside `<Suspense>`; not investigated (this change only touched its grid classes).

## Workspace checks

| Check | Result |
|---|---|
| `pnpm lint` (8 tasks, web ESLint and `expo lint` included) | ✅ pass |
| `pnpm typecheck` (13 tasks) | ✅ pass |
| `pnpm build` (7 tasks). The web production build ran **with the API stopped**. | ✅ pass |
| `pnpm test` (10 tasks: API, validation, design-tokens, i18n, api-client) | ✅ pass |
| `pnpm check:clients` (now also checks design-tokens and i18n for server-only imports) | ✅ pass |
| `pnpm openapi:check` | ✅ contract in sync (the backend contract is unchanged) |
| `node scripts/check-screen-matrix.mjs` | ✅ 193 of 193 operations mapped |
| `npx expo-doctor` | ✅ 20/20 |
| `npx expo export --platform ios --platform android` | ✅ Hermes bundles: iOS 5.3 MB, Android 5.5 MB |

## Unit tests added

| Package | Tests | Notable assertions |
|---|---|---|
| `@hobbi/design-tokens` | 19 | WCAG AA for ink and muted text on every surface. Ink on chrome, regular and thick glass (plus the Android dense fills) composited over **black and white**. Muted text on the thick and calm materials. Every status badge, all 12 category pairs, the primary button and links, in light and dark. The token CSS declares each light token on `:root`, redeclares it for both dark selectors, and has all three opaque fallbacks. |
| `@hobbi/api-client` | 18, with type checks | Failure classification and field-error mapping. **Five concurrent 401s cause exactly one refresh**, and every request is replayed with the new token. A rejected refresh token ends the session without retrying. A failed login never triggers a refresh. A POST body is replayed. A failed refresh returns the original 401 instead of throwing. Query keys, cursors, UUID v4 idempotency keys. The realtime envelope, unsubscribe and reconnect. The event types equal `@hobbi/validation/realtime` (checked by `vitest --typecheck`). |
| `@hobbi/i18n` | 4, plus the type check | The Arabic and English keys match. Every Arabic string contains Arabic script. All 99 error codes are covered (also enforced by `Record<ErrorCode, …>`). Western digits in Arabic. |

## Web end-to-end (Playwright 1.66, `apps/web/e2e`)

**UI/UX pass (2026-12-26, latest):** the full suite had **160 passed, 0 failed, 8 skipped on purpose**, plus 67/67 for the navigation-related specs after the explorer tab reorder. The new `ux-enhancements.spec.ts` (9/9 with axe) and `location.spec.ts` (6/6, with "choose an area") pass. API e2e: 278/278. Native: J1, J4, location and club passed on iOS and Android; J2, arabic-dates and rtl-language passed on iOS. Details, fixes and untested areas are in [UI-UX-Test-Report.md](UI-UX-Test-Report.md).

**146 passed, 2 failed, 8 skipped on purpose** in the latest full run (2026-12-26, after the page-gap slices). Both failures were A07, from the analytics defect described below. After the fix, the affected specs passed: 19 passed and 2 skipped by design. Before that: **131 passed, 2 failed, 8 skipped on purpose** (a full run on 2026-12-26, after the server-rendered public pages, while the native regression ran against the same API). Both failures were J6 on desktop and mobile Chromium. Its helper paged through the shared admin moderation queue, which tonight's uploads had made much longer, and a "Load more" click raced the list re-rendering. The helper now pages further, retries a detached button and opens the case by its link's URL, as J7's does. J6 then passed 3 of 3. The run before that, the same day before P01–P03, was **127 passed, 0 failed, 8 skipped**. The 8 skips: 4 UI sign-in tests that run in one project only, to stay inside the login rate limit; and 4 WebKit runs of tests that sign in or register through the UI (J3, A06, A04/A05, A07), because WebKit refuses Secure cookies over http://localhost (G-21). The same day, `pnpm lint`, `typecheck`, `test` and `build` passed, as did `openapi:check`, `check:clients` and the matrix script (193 of 193). Earlier record: **93 passed, 1 failed, 5 skipped on purpose** (Phase 4, after J7 and J8, one full run on 2026-12-25). The failure was the foundation sign-out test: its `Account` button locator also matched E28's new "Delete my account" button (a strict-mode violation). The locator is now exact, and the foundation file then passed (47 passed, 4 skipped by design). Earlier the same day, after J7 web, a full run had 84 passed and 1 failed: the new J7 test on mobile Chromium clicked AD11's link while "Load more" was reflowing the long shared queue; the test now opens the listed link's URL, and J7 passed 6 of 6. Four skips are UI sign-in tests that run once to respect login rate limits; the fifth is J3's UI registration on WebKit (G-21). The skipped tests are UI sign-in tests that run in one project only, to stay inside the API's login rate limit. The app was served from a production build pointed at the isolated e2e API (`scripts/e2e-api.mjs`, port 3012, database `hobbi_e2e`).

| Area | Desktop Chromium | Mobile Chromium (Pixel 7) | Desktop WebKit |
|---|---|---|---|
| Locale: Accept-Language redirect to `/ar`, `lang`/`dir` rendered on the server, query string kept on the API's fixed links, cookie wins, unknown locale returns 404 | ✅ | ✅ | ✅ |
| Theme and material: the cookie applies before hydration; the OS dark preference is followed | ✅ | ✅ | ✅ |
| Sign-in: signed-out redirect with `next`, client validation, localized API error in Arabic (`INVALID_CREDENTIALS`), sign-in to `next`, sign-out notice | ✅ | validation and redirect ✅ (sign-in skipped) | validation and redirect ✅ (sign-in skipped) |
| Explorer shell, settings (language → `/ar` RTL, dark, reduce transparency, all persisted), security (this device, confirmation before signing out other devices), no horizontal overflow | ✅ | ✅ | ✅ |
| Session-ended dialog after the cookie is lost mid-session, then sign-in with `reason=expired&next` | ✅ | ✅ | ✅ |
| Club shell with the no-club state; admin console shell | ✅ | ✅ | ✅ |
| Gallery in `en` and `ar`: the four material combinations, the opaque fill value, `blur(24px)` on glass, **text colour inside themed subtrees**, no overflow | ✅ | ✅ | ✅ |
| Realtime: the Socket.IO provider connects with the session cookie and receives `unread.counts` (dev-only status line) | ✅ | ✅ | ✅ |
| **J1 booking journey** (`journey-booking.spec.ts`), fresh accounts per run: register a club (C01), add a location (C06), create an activity (C08), add a session and see publishing refused before verification (C09), upload a PDF in the browser and submit verification (C04), admin approves in the UI (AD07, AD08), publish; explorer lands on Discover from `/home`, searches, opens the activity, requests a spot with a note (E01, E03, E04), sees Pending; club approves (C10); explorer opens the QR ticket (E08, E09); club checks in by ticket code and the roster shows Present (C11); after the session ends, the explorer posts a 5-star review (E08) | ✅ | ✅ | ✅ |
| **J2 waitlist offer** (`journey-waitlist.spec.ts`), seeded through the public API (club side, a free capacity-1 session 26 h out, a holder's pending booking): join the waitlist on the activity page; the holder cancels and the offer arrives over realtime (bell count), opens from E20 into E10 with a live countdown, and Accept opens a Pending booking. Decline shows its end state. Expiry: the deadline passes while E10 is open, Accept gets `OFFER_EXPIRED` and the page shows "offer ended"; after a reload it opens on that state | ✅ | ✅ | ✅ |
| **J3 club onboarding** (`journey-club-onboarding.spec.ts`): register as a club through A03 (from the sign-in link), `/home` → C01; C03 shows Unverified; C06 location, C08 draft, C09 weekly series; publishing refused with the link to C04; browser PDF upload and submit; the admin requests information in AD08; C04 shows "Needs info" with the note and the club answers; the admin approves; C03 shows Verified; publishing refused with `SUBSCRIPTION_REQUIRED` and no upgrade link; subscription set by the admin API (Q-07); published; a visitor finds it. Plus: under-18 and taken-email refusals in the form, and the API's own under-18 refusal | ✅ | ✅ | ✅ refusals; journey skipped (G-21) |
| **J4 session day** (`journey-session-day.spec.ts`), the club in the UI, explorers through the API: roster → the session's requests with "1 of 1 seats held · 0 free" → reject (the API shows the seat offered to the waiter) → approve the waiter → announcement (the participant's notification arrives) → remove a new waitlist entry (no "offer" button while no seat is free) → cancel the approved booking, the reason required and stored | ✅ | ✅ | ✅ |
| **J5a community** (`journey-community.spec.ts`): activity → club (E06); follow, mute and unmute; request to join an approval-mode community; the club approves in C14; a club account has no follow or join controls; the new member posts with an image, shown "in review", and the API shows staff can't see the image; like (optimistic) and comment on the club's post | ✅ | ✅ | ✅ |
| **J5b messaging** (`journey-messaging.spec.ts`), two live browsers: explorer messages the club from E06; the club sees it in C18 with an unread count; "Seen" appears on the explorer's side without reload; the club's reply arrives live; no staff name anywhere, and the API shows the reply sent as the club (`userId: null`); explorer messages another explorer from E16 | ✅ | ✅ | ✅ |
| **J6 moderation and appeal** (`journey-moderation.spec.ts`): an explorer's post image (uploaded through the API) waits in review and another user gets no URL; the admin opens it from AD09 and rejects it in AD10 with a reason; the explorer opens the `moderation.decided` notification into E29, sees Rejected and appeals once (the form disappears, "being reviewed" shows); the admin finds it under Appeals in AD09, reads the statement and approves; E29 shows Approved and only then can the other user see the image | ✅ | ✅ | ✅ |
| **J7 safety** (`journey-safety.spec.ts`): a member reports two community posts (E27; a second report on the same post is refused with 409); the club hides one and escalates the other in C16, and the reporter's name appears nowhere in the club's view or its API answer; the admin sees the reporter in AD12, removes the post with a reason, the report becomes `actioned`, the post 404s for a bystander and the author's `content.removed` notification shows the reason. Block from E16 lands on E26; both sides get 404 for each other's profile; the thread stays readable but read-only, and the blocked person's message is reported from it; unblock in E26, and the follow is not restored | ✅ | ✅ | ✅ |
| **J8 account lifecycle** (`journey-account.spec.ts`), fresh accounts: E28 refuses a wrong password inline, then moves the account to A09 (`pending_deletion` with a scheduled date); another screen sends it back to A09 and the API answers 403; "Keep my account" restores `active`. A club owner is refused with `OWNS_CLUBS`. Suspension: with realtime connected, the admin suspends the person through the API, the open page signs out at once to the sign-in notice "This account is suspended.", `/v1/me` answers 401 and signing in is refused | ✅ | ✅ | ✅ |
| **Admin console** (`admin-console.spec.ts`, 2026-12-26), fresh accounts and clubs only: AD01 shows queues (the reports tile opens AD11), totals and 30 days of UTC counts with a totals row. AD02 finds a new person by name; AD03 keeps Suspend disabled for a 2-character reason, suspends (the person's `/v1/me` answers 401), restores (API `active`), and its audit link opens AD15 with `admin.user.suspended` and `admin.user.restored`. AD04 finds a new club; AD05's link opens AD13 with the owner's campaign; the subscription note needs 3 characters, and "Past due" is saved (API and AD14 agree). AD06 unpublishes with a reason, shows the lock, and discovery answers 404. Suspending the club hides it (404) and restoring brings it back (200), both audit-logged | ✅ | ✅ | ✅ |
| **Club management** (`club-manage.spec.ts`, 2026-12-26), a fresh verified club: C05 saves description, phone (normalised to E.164) and website, which the public API returns, and an emptied website becomes `null`. C26 switches to Open, after which a join request is `active` at once, then switches back. C25 shows Active. C24: the invite stays disabled with no permission chosen, the invitation is listed as Pending with its permission, and after revoking it shows Revoked. C21: a real review (booked, approved, session ended, reviewed through the API) appears with the summary; the owner's reply is shown and returned by the API | ✅ | ✅ | ✅ |
| **Club community and growth** (`club-grow.spec.ts`, 2026-12-26), a fresh verified club with an active subscription. C15: a post made as the club is returned with the club as its actor. Pinning moves the member's post first (API `pinned`). Hiding makes it 404 for a bystander while the moderator still sees it; showing it again restores it. A story uploaded as club media is listed, then deleted. C17 lists the follower with a total of 1. C20: a draft is saved, then sent; it reaches `sent` and the follower is notified. A second campaign is scheduled, then cancelled (`cancelled`). A third draft is deleted (404). C13: from the schedule, "Sent to 1 participants", and the message is in the participant's conversation. C22 counts the booking and the follower. C23: the bookings CSV downloads and contains the participant | ✅ | ✅ | ✅ |
| **Explorer profile and social** (`explorer-profile.spec.ts`, 2026-12-26), fresh accounts. A06: UI registration as an explorer leads to interests; two are picked, then Discover opens, and the API lists both (WebKit skipped, G-21). E22/E23: name, `@username`, bio, city and phone are saved; the phone is normalised to E.164 and the API agrees. Interests chosen from the profile come back to it. E21: a real review with the club's reply. E15 finds a person by name and opens them. E17: a person's followers; following people and clubs; friends on your own profile only. E05 finds a verified club by name and opens it. E14: a story is shared from the feed, opened in the viewer with its caption, paused, then deleted; it is gone from a follower's feed | ✅ | ✅ | ✅ (A06 skipped) |
| **Account recovery and invitations** (`auth-recovery.spec.ts`, 2026-12-26), with links from the e2e mail outbox. A04 is reached from sign-in and shows the same confirmation for an unknown address and a real one. A05: the emailed link opens the reset page; mismatched passwords are refused inline; the new password is set and sign-in shows the "password changed" notice. Earlier sessions now answer 401, the link fails a second time, and signing in with the new password opens Discover. A07: a signed-out manager opens the link, signs in, returns to it with the token and accepts. The owner's API and C24 show the manager with the invited permissions and the invitation as Accepted. C02: the manager, now with two clubs, switches to the other one | ✅ | ✅ | skipped (G-21, UI sign-in) |
| **Server-rendered public pages** (`public-pages.spec.ts`, 2026-12-26). The raw HTML of `/en` holds the hero, the categories and a canonical link. `/en/activities/{id}` and `/en/clubs/{id}` hold the title in `<title>`, `og:title`, the `ar` alternate and the body heading, before any script runs. In the browser each page hydrates without console errors and the client takes over. A signed-in explorer opening `/en` is sent to Discover | ✅ | ✅ | ✅ |
| **Public reviews and person posts** (`reviews-public.spec.ts`, 2026-12-26): a real review with the club's reply appears on the activity page (summary, review, reply) and in the club's Reviews tab; a person's public post appears on their profile | ✅ | ✅ | ✅ |
| **Location** (`location.spec.ts`, 2026-12-26), using the browser's geolocation: From Budapest, "Near me" puts `near=47.50,19.04` in the URL and finds the seeded activity; from (10, 10) nothing matches. E23 saves the position rounded to `{47.498, 19.04}`, then removes it. | ✅ | ✅ | ✅ |
| **Campaign reminder** (`campaign-reminder.spec.ts`, 2026-12-26): choosing "Activity reminder" switches the audience to "Participants of a session"; with an activity and a session picked, the draft saves as `activity_reminder` for `session_participants` and that session | ✅ | ✅ | ✅ |
| **Club schedule and places** (`club-partials.spec.ts`, 2026-12-26): C03 shows the 30-day overview with the booking request counted. C06 renames a location (API agrees). C09 raises a booked session's capacity to 9 (API agrees), and a weekly series goes from Tuesday to Tuesday and Thursday (`byWeekday` [2, 4]) | ✅ | ✅ | ✅ |
| **Booking announcements and multi-image posts** (`booking-posts-extras.spec.ts`, 2026-12-26): a club announcement appears on E08 for that session. A post gets two images ("1 of 10", then "2 of 10") and the API returns two media. J5a, which uploads through the same composer, was rerun and passes on all three browsers | ✅ | ✅ | ✅ |
| No console errors or hydration errors on any test. Only 401/404 answers from the API origin are ignored; a test that expects a 404 declares it. | ✅ | ✅ | ✅ |

**Two steps of J1 bypass the UI on purpose**, because no screen exists for them: the admin sets the club subscription through `PUT /v1/admin/clubs/{id}/subscription` (Q-07, no billing provider), and `e2e/support/time-travel.ts` ends the session with one SQL update on the local `hobbi_e2e` database. That helper is test harness only, never imported by the app; it refuses a non-local database. The API's own journey tests move time the same way.

**Defects found by the J1 run and fixed:**

- On phones, the activity page's fixed "Request a spot" bar sat under the explorer's bottom tab bar and couldn't be tapped. The explorer shell now publishes its bar height as `--hb-bottom-bar`, and the page's bar sits above it.
- Searching before hydration submitted the form natively and lost the query (the input had no `name`). It now has `name="q"`, so the search works before JavaScript loads.
- Routes with dynamic segments failed the production build under `cacheComponents` (`usePathname()` outside `<Suspense>`). The client-only gates and the session-expired dialog are now inside Suspense boundaries.

**Flake seen once and handled:** in one full run, WebKit read the light body colour right after navigation in "applies saved preferences before hydration" (5 isolated reruns and the other full runs passed). The `data-theme` and `data-material` attributes, which prove the pre-hydration claim, were already correct; the colour read now retries.

**Defect found by visual review and fixed:** text inside a dark subtree of the gallery rendered in the light theme's ink. The shadcn aliases were declared on `:root` only, so custom properties resolved at the root. They are now also declared on `[data-theme]` and `[data-material]`, and a test assertion covers it.

## Native (Maestro, Expo Go, `apps/mobile/.maestro`)

### Mobile Explorer redesign (2026-12-28)

- iPhone 17 Pro simulator on iOS 26.5 with Expo Go and the isolated e2e API. J1 passed from Discover through request, approval, ticket, check-in and review. Visually checked the dark Discover and ticket layouts and the light Profile layout.
- Profile editing, interests, review history, people search, connections and club search passed. The iOS keyboard-dismiss swipe initially closed the story composer. After giving the caption a Done key and moving Publish to the footer, the focused story flow passed publish, playback, pause and deletion, including the API check. The password recovery UI also passed.
- J7 passed reporting, blocking, reporting from a read-only conversation, confirming unblock, and the downstream club and admin moderation steps. The Maestro flow now centers the club reports link before tapping so the floating tab bar cannot intercept it.
- Mobile lint, TypeScript checking, and the screen matrix check passed.

### Previous native runs

| Flow | iOS 26.5 simulator (iPhone 17 Pro) | Android API 36 emulator (Pixel 9 Pro) |
|---|---|---|
| `explorer-session`: client validation, sign-in with tokens in SecureStore, settings, sessions list with "This device", back, sign-out with notice | ✅ | ✅ |
| `club-shell`: club account routing, no-club state, sign-out | ✅ | ✅ |
| `admin-web-only`: FD-03 screen for admins | ✅ | ✅ |
| `rtl-language`: Arabic UI and back to English (in Expo Go: Arabic text, left-to-right layout, restart notice, per G-13) | ✅ | ✅ |
| `explorer-session` realtime step: the in-app socket connects and receives its first event. In Phase 4 this was re-run with `transports: ['websocket']` only (no polling fallback). | ✅ | ✅ |
| `arabic-dates` (Phase 4): Arabic relative times through the Intl polyfill, with Western digits | ✅ | ✅ |
| `gallery`: which glass implementation rendered (asserted) | ✅ `liquid-glass` (system `GlassView`) | ✅ `blur` (`BlurView` with `BlurTargetView`) |
| **After J3 (club tabs, keyboard insets), full sequential regression:** J1, J2, J3 and the six flows | ✅ all (J1 and J2 after their search step moved to the keyboard's Search key: with the keyboard-inset fix, Maestro's iOS `hideKeyboard` gesture lands on a result card) | ✅ all (`club-shell` failed once at launch, before the welcome screen, and passed on a rerun) |
| **After J2 (header bell, shared harness):** the six flows above | ✅ 6/6 | ✅ 6/6 (`explorer-session` first failed when iOS and Android ran in parallel against the same test account, then passed alone; Maestro itself also crashed on iOS in that parallel run. Runs are sequential from now on) |
| **Phase 4 J1 tabs:** the six flows above, updated so sign-in lands on the role's first tab (Discover, or Requests for clubs) and Settings opens from the tab bar | ✅ 6/6 on the final code | ✅ 6/6 on the final code |
| **J1 booking journey** (`.maestro/j1/run.mjs`, fresh accounts per run): the script seeds a verified club with a published activity through the API, then Maestro runs explorer request (E01–E04, Pending shown) → club approve (C10) → explorer ticket, code equal to the API's (E07–E09) → club check-in by code (C11) → session ended by the guarded SQL helper → explorer five-star review (E08). Between flows the script checks the API: booking approved, attendance `present`, review stored. | ✅ (see note) | ✅ (see note) |
| **J8 account lifecycle** (`.maestro/j8/run.mjs`), fresh accounts: E28 from Security with the password and a confirmation → A09 → "Keep my account" → Discover (the API shows `active`); then, signed in with realtime connected, the script suspends the account through the admin API and the app returns to the welcome screen with "This account is suspended, so you were signed out." | ✅ | ✅ |
| **Explorer profile and social** (`.maestro/profile/run.mjs`, 2026-12-26), fresh accounts. E22 is the Profile tab. E23 saves name, bio and city, and the API agrees. A06 saves an interest, which Profile shows. E21 shows a seeded review with the club's reply. E15 finds a friend from the feed; E17 lists their followers, then your own friends and followed clubs. E05 finds a verified club from Discover. E14 shares a story with a photo, opens it, pauses and deletes it; the API no longer lists it. A04 sends a reset link, confirmed through the e2e mail outbox | ✅ | ✅ |
| **Club management** (`.maestro/club/run.mjs`, 2026-12-26), a seeded verified club with a participant, a follower, a member post and a review. C05 saves the description, C26 switches to Open, C25 shows Active, C24 sends an invitation (Pending), and C21 publishes a reply; the API confirms each. C15 pins the member's post. C13 sends to 1 participant, and the message reaches their conversation. C17 lists the follower. C22 shows the overview. C20 saves a draft and sends it (`sending` or `sent`) | ✅ | ✅ |
| **Public reviews and person posts** (`.maestro/reviews/run.mjs`, 2026-12-26): the same through deep links: the review and reply on the activity screen and in the club's Reviews tab, and the person's post on their profile | ✅ | ✅ |
| **Location** (`.maestro/location/run.mjs`, 2026-12-26), with the simulator's position set to Budapest and the permission prompt accepted: "Near me" finds the seeded activity, and E23 saves the rounded position (checked through the API) | ✅ | ✅ |
| **Club extras** (`.maestro/club-extra/run.mjs`, 2026-12-26): a C20 reminder for a chosen session saves (the API shows `activity_reminder` and the session); on Android, C23 saves the bookings CSV through the folder picker, and the file is in Documents (checked with `adb`); then C03 shows the overview, C06 renames a location, C09 raises a session's capacity to 9 and moves a weekly series from Tuesday to Tuesday and Thursday (all checked through the API). Ending a series natively was not exercised | ✅ | ✅ |
| **Explorer extras** (`.maestro/explorer-extra/run.mjs`, 2026-12-26): E08 shows the club's announcement. "Add to calendar" opens the share sheet with `hobbi-booking.ics` on iOS, and saves it through the folder picker on Android. E13 publishes a post with two photos; the API returns two media | ✅ | ✅ |
| **J7 safety** (`.maestro/j7/run.mjs`): the explorer reports a post (E27, a modal screen), blocks a person from E16 (lands on E26), long-presses the blocked person's message in the read-only thread to report it, and unblocks; the club hides the spam post and escalates the second report in C16 (no reporter name shown). The script checks the API: the message report reached the admins, no blocks are left, the follow was not restored, the hidden post 404s for a bystander, the report is escalated, and after the admin removes the post (API, admin is web-only) the author has one `content.removed` notification without the reporter's name. | ✅ | ✅ |
| **J5 community and messaging** (`.maestro/j5/run.mjs`): activity → club → follow and request to join; the club approves in C14; like and comment from the Community tab (the feed's comment count updates); post in the community with a photo ("in review"; the API shows staff can't see it); message the club with the thread open while the club reads and replies through the API: the reply and "Seen" arrive live; the club replies from its Inbox tab, sent as the club. | ✅ | ✅ |
| **J6 moderation and appeal** (`.maestro/j6/run.mjs`): admin decisions go through the admin API (admin is web-only on native, FD-03). The explorer's post image is rejected; in the app the `moderation.decided` notification opens E29 showing Rejected, and the explorer appeals; the script checks the appeal is open and the image still private; the admin approves the appeal; E29 shows Approved and another user can now see the image. | ✅ | ✅ |
| **J4 session day** (`.maestro/j4/run.mjs`): the club, in the app: roster → session requests → reject; approve the waiter who accepted the freed seat; send an announcement; remove a waitlist entry (C12); cancel an approved booking with a reason. The API is checked after each step (rejected, offered, approved, announcement delivered, removed, cancelled with the reason). | ✅ | ✅ |
| **J2 waitlist offer** (`.maestro/j2/run.mjs`): join the full session's waitlist in the app → the holder cancels (API) → realtime bell badge → E20 → E10 countdown → Accept → Pending booking (checked through the API); decline from the waitlist list; an expired offer (guarded SQL) opens on "offer ended" with no Accept. On Android the flow opens E20 by deep link, because Expo Go's floating developer button covers the bell's spot (a real build has none); the badge itself is asserted on both. | ✅ | ✅ |

| **J3 club onboarding** (`.maestro/j3/run.mjs`): register a club account (A03 in the app on Android; through the API plus the sign-in screen on iOS, see below) → C01 → C03 Unverified with the subscription badge → C04 photo from the library, uploaded with `expo-file-system` to the presigned URL, submitted → C06 location, C08 activity, C09 session with the default times; publishing refused with the way to C04 → the admin requests information (API; admin is web-only on native) → C04 shows the note and the club answers → the admin approves (API) → C03 Verified; publishing refused for the subscription only, with no upgrade link → subscription set (Q-07, API) → published; the public search finds it. The script checks the API state after each step. | ✅ (A03 via API, see below) | ✅ |

**Native A03 on iOS is not automated.** In the iOS 26.5 simulator, Maestro can't type into a secure field on the registration screen: the simulator shows no software keyboard there, and the field receives at most one character, even with a plain 12-character string. Sign-in's secure field types fine, and the same form receives the full password on Android. Six configurations were tried (controlled and uncontrolled, `new-password` and `password` content types, no `maxLength`, a keyboard-avoiding wrapper); none changed it, and no AutoFill or strong-password UI appeared. So it is recorded as a test limitation, not a product defect, but it is **not verified on iOS** until someone types on a device or a development build.

**Defects found by the J3 native runs and fixed:**

- Android uploads failed ("Can't reach Hobbi"): the presigned headers include `Content-Length`, which Android's HTTP stack refuses from callers (iOS ignores it). Native now skips `Content-Length` and `Host`, takes the size from the file on disk, and keeps the original image bytes (picker quality 1), so the signed size matches what is sent.
- On every native form screen, fields below the middle were hidden behind the keyboard (a tap there reached the keyboard instead). The shared `Screen` now adjusts its scroll insets for the keyboard; the registration form also moves through its fields with Return.

**J1 verified on the final code (2026-12-24):** after the isolated `hobbi_e2e` database was reset with a new test password, J1 passed on the committed code (`b95f8ee`) on the iOS 26.5 simulator and the Android emulator, and the full web suite passed again (50 passed, 4 skipped by design), including web J1 on all three browser projects. Earlier passes on slightly older code are superseded by these runs.


**Defect found while building C15 (2026-12-26):** a story published as the club needs media uploaded for the club (`clubId` on the upload). The first version uploaded it as the person's media, and the API answered 422. Fixed before commit.

**Defect found by the full web run (2026-12-26):** the new dashboard overview called analytics for clubs without an active subscription. The API answers `SUBSCRIPTION_REQUIRED` (422, Q-07), which failed A07, where a manager switches to their own new club. The overview, and the follower counts on the audience pages, are now requested only when the subscription is active (owners see it on the dashboard; managers, who can't, still try). ESLint now ignores Playwright's report and results folders, whose bundled trace viewer it had been linting.

**Regression caught while adding multiple images (2026-12-26):** remounting the web upload control after each image hid the uploaded image and its "In review" status, and J5a failed. The composer now lists each uploaded image with its status.

**Usability defect found by the C09 native flow (2026-12-26):** the capacity field used iOS's number pad, which has no return key, so the keyboard could not be closed and covered Save. It now uses the numbers-and-punctuation keyboard, whose return key closes it.

**Defect found while adding native session audiences (2026-12-26):** the web campaign editor allowed an activity reminder with any audience, but the contract requires `session_participants` (`campaignShapeIssue`, Q-56), so such a draft failed with a validation error. Both editors now offer only the audiences the chosen type allows.

**Found while building P01–P03 (2026-12-26):** Next.js refused to prerender P02 and P03, whose client views read the clock; the pages are now rendered per request (`connection()`). On WebKit, P01's activity cards failed hydration because Node and Safari format times differently; those `Intl` spans now accept the browser's text (`suppressHydrationWarning`).

**Defect found in review and fixed (2026-12-26):** AD05's subscription form always sent an empty period end and `cancelAtPeriodEnd: false`, so a status-only save would have erased a recorded period end. It now sends those fields only when they are changed; the API keeps fields that are left out. The admin spec asserts that a status change keeps an existing period end.

**Test harness defect found by the admin console spec and fixed (2026-12-26):** inside a test, Playwright's `request.newContext()` inherits the test's `use` options. A spec running as the admin therefore registered each new account with the admin's cookie, and the API's session-fixation defence (a sign-in replaces the browser's previous session) ended the admin session. `newAccount` in `e2e/support/seed.ts` now always starts with an empty cookie jar. The API behaved correctly.

**Defects found by the J8 runs and fixed:** on native, "Keep my account" left a blank screen: when the account left A09, the protected root stack had no screen to show. The root gate now sends the account home when it leaves the grace period. The native Settings tab grew longer with "Blocked people", and `explorer-session.yaml` tapped sign-out while the list was still scrolling, which hit the tab bar; the flow now finishes scrolling first (the screen itself scrolls the button clear of the tab bar). That flow then passed on iOS and Android. Two runs in between that "failed" never started a flow: a shell loop passed the device and app id as one argument, so Maestro got an invalid device id.

**Final native pass (2026-12-26, after the page-gap slices):** it covered the flows that had never run, plus those whose screens changed after they last passed.
- **Android:** J8, J1, J5 and J6 passed. J2 failed once during the full web run (sign-in landed late, under load), then passed alone.
- **iOS:** J1, J2, J3, J5, J6, J7 and the profile suite passed.
- **Club extras:** rerun on iOS after the analytics change; passed.
- **Not rerun, because their screens did not change after they passed:** J4, explorer-session and club-shell.

**Native regression after the Profile tab and the native club screens (2026-12-26):**
- **iOS:** before the club screens, explorer-session, club-shell and J1–J8 all passed; the profile and club suites then passed after their changes.
- **Android:** after both changes, explorer-session, club-shell and J1–J7 passed. The profile and club suites had passed on their own earlier.
- **Stopped on request before it finished:** Android J8, and the iOS reruns of J3, J5, J7 and the profile suite after the club changes (the dashboard and composer changed).

**Native regression after J7 and J8 (2026-12-25):** J5 passed on iOS and on Android. J1 passed on Android and, on a rerun, on iOS. The first iOS run failed at the `send-booking` tap already recorded as flaky after J6. The first Android J5 run failed (the club saw no request to join) only while it ran in parallel with the iOS run against the same API; alone it passed. `explorer-session.yaml` passed on both. **J2, J3, J4 and J6 were last run natively before the J7 and J8 changes**; their ✅ marks above come from those earlier runs.

**Test fixes from the J6 regression:** iOS J1's `send-booking` tap was marked failed although the request went through (the screenshot shows "Request sent", Pending): Maestro's tap retry looked for the button after the sheet had already swapped. The tap no longer retries; the next step still requires the sent state. One iOS J3 run failed before the app loaded, inside Expo Go's own update cache (`SQLiteGetResultsError ... UNIQUE constraint failed: updates.scope_key`), not in Hobbi.

**Defects found by the J5 runs and fixed:** the feed's comment count stayed stale after commenting (only the post refreshed; now the feed and club posts refresh too, web and native); on native the Requests tab's icon ("tray"/"inbox") gave it the accessible name "Inbox", which clashed with the club Inbox tab (now a checklist icon).

**Defects found by the J3 web run and fixed:** the browser upload set `Content-Length` from the presigned headers, which browsers refuse (a console error on every upload; the upload itself worked). Forbidden headers are now skipped.

**Defects found by the J1 native runs and fixed:** the iOS back button showed and announced "(tabs)" (the route group's name); it is now chevron-only with "Back" as its accessible name. The 26-character ticket code wrapped awkwardly with wide letter spacing.

No runtime errors were logged by Metro during the final runs. The implementation each platform used is asserted by the `gallery` flow, not inferred from screenshots. Screenshots were reviewed for the iOS welcome, settings and Arabic screens and the Android settings and gallery.

**Defects found on devices and fixed:**

1. A realtime refresh loop on native, which reached 429 on the refresh endpoint. The root cause is G-15. Fixed with long-polling plus at most one bounded refresh.
2. A "Session ended" notice on a first launch with no previous session.
3. An unhandled rejection when a refresh failed inside the fetch wrapper.
4. Hermes missing `Intl` crashed the security screen (G-16).
5. An endless RTL reload loop in Expo Go (G-13).
6. The "You signed out" notice was overwritten by the post-logout socket.
7. The sign-in screen had no visible back control.

## Not tested or blocked (not claimed)

- **Native club switcher (C02):** not built; native club screens use the account's first club.
- **Native A03 on iOS:** see the J3 note; automated on Android only.
- **Native activity cover image (C08):** not built yet.
- **Manual waitlist offer (BR-WL-4):** built on web and native, but not reachable through ordinary flows: every freed seat is offered automatically, and a manual offer needs a free seat while people wait. The button shows only then; the API's own tests cover the offer.
- **"Add to calendar" on native:** not built. Writing the `.ics` file and opening the share sheet needs `expo-sharing`, which is not installed (needs your approval); native shows a note that it's on the web.
- **Native RTL layout with a development build (G-13):** not done in Phase 4 yet. All native runs used Expo Go.

- **Physical devices:** no iPhone or Android phone was tested, so physical-phone networking is untested. Simulator and emulator only.
- **Development builds:** not built (FD-08 bundle ids). On-device iOS 26 glass, RTL layout mirroring on native, push and `expo-updates` reload are untested.
- **iOS < 26 and Android < 12 material fallbacks:** the code paths exist but have not been run on those OS versions.
- **Performance:** no profiling of glass rendering yet (Chrome trace and React Native perf monitor). The LIQUID_GLASS matrix §4 plan still applies.
- **Accessibility tooling:** no axe scan (no package approved yet), no VoiceOver or TalkBack pass, no Dynamic Type or font-scale pass. Contrast is covered by the token tests.
- **Web e2e in CI:** not wired yet. It needs a running API with a CI environment in the workflow. CI already runs lint, typecheck, build, unit tests, the client checks and the screen-matrix check. The workflow has never run on GitHub (no remote).
- **Realtime event delivery to screens:** the connection and the first `unread.counts` event are verified in-app on web, iOS and Android. Message and revocation handling have no consumer screens yet. On web, `booking.*` and `waitlist.*` notifications now refresh the booking lists (E07, E08, C10); that refresh has no automated test yet.
