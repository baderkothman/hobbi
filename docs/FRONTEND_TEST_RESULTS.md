# Frontend Test Results

Phase 3 (foundation) and the start of Phase 4, 2026-12-24, branch `feat/frontend-foundation`. Every result below was run against the **real local API** (`node --env-file=.env dist/main.js`, PostgreSQL 17 and MinIO in Docker). There are no mocks; the only fixtures are the isolated component galleries. Untested areas are listed at the end and are **not** claimed as working.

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

**93 passed, 1 failed, 5 skipped on purpose** (Phase 4, after J7 and J8, one full run on 2026-12-25). The failure was the foundation sign-out test: its `Account` button locator also matched E28's new "Delete my account" button (a strict-mode violation). The locator is now exact, and the foundation file then passed (47 passed, 4 skipped by design). Earlier the same day, after J7 web, a full run had 84 passed and 1 failed: the new J7 test on mobile Chromium clicked AD11's link while "Load more" was reflowing the long shared queue; the test now opens the listed link's URL, and J7 passed 6 of 6. Four skips are UI sign-in tests that run once to respect login rate limits; the fifth is J3's UI registration on WebKit (G-21). The skipped tests are UI sign-in tests that run in one project only, to stay inside the API's login rate limit. The app was served from a production build pointed at the isolated e2e API (`scripts/e2e-api.mjs`, port 3012, database `hobbi_e2e`).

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
| No console errors or hydration errors on any test. Only 401/404 answers from the API origin are ignored; a test that expects a 404 declares it. | ✅ | ✅ | ✅ |

**Two steps of J1 bypass the UI on purpose**, because no screen exists for them: the admin sets the club subscription through `PUT /v1/admin/clubs/{id}/subscription` (Q-07, no billing provider), and `e2e/support/time-travel.ts` ends the session with one SQL update on the local `hobbi_e2e` database. That helper is test harness only, never imported by the app; it refuses a non-local database. The API's own journey tests move time the same way.

**Defects found by the J1 run and fixed:**

- On phones, the activity page's fixed "Request a spot" bar sat under the explorer's bottom tab bar and couldn't be tapped. The explorer shell now publishes its bar height as `--hb-bottom-bar`, and the page's bar sits above it.
- Searching before hydration submitted the form natively and lost the query (the input had no `name`). It now has `name="q"`, so the search works before JavaScript loads.
- Routes with dynamic segments failed the production build under `cacheComponents` (`usePathname()` outside `<Suspense>`). The client-only gates and the session-expired dialog are now inside Suspense boundaries.

**Flake seen once and handled:** in one full run, WebKit read the light body colour right after navigation in "applies saved preferences before hydration" (5 isolated reruns and the other full runs passed). The `data-theme` and `data-material` attributes, which prove the pre-hydration claim, were already correct; the colour read now retries.

**Defect found by visual review and fixed:** text inside a dark subtree of the gallery rendered in the light theme's ink. The shadcn aliases were declared on `:root` only, so custom properties resolved at the root. They are now also declared on `[data-theme]` and `[data-material]`, and a test assertion covers it.

## Native (Maestro, Expo Go, `apps/mobile/.maestro`)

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

**Test harness defect found by the admin console spec and fixed (2026-12-26):** inside a test, Playwright's `request.newContext()` inherits the test's `use` options. A spec running as the admin therefore registered each new account with the admin's cookie, and the API's session-fixation defence (a sign-in replaces the browser's previous session) ended the admin session. `newAccount` in `e2e/support/seed.ts` now always starts with an empty cookie jar. The API behaved correctly.

**Defects found by the J8 runs and fixed:** on native, "Keep my account" left a blank screen: when the account left A09, the protected root stack had no screen to show. The root gate now sends the account home when it leaves the grace period. The native Settings tab grew longer with "Blocked people", and `explorer-session.yaml` tapped sign-out while the list was still scrolling, which hit the tab bar; the flow now finishes scrolling first (the screen itself scrolls the button clear of the tab bar). That flow then passed on iOS and Android. Two runs in between that "failed" never started a flow: a shell loop passed the device and app id as one argument, so Maestro got an invalid device id.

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
