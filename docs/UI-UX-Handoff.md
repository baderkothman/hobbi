# UI/UX Pass: Handoff

Paused on 2026-12-26 at the user's request; resumed and re-verified on 2026-12-27 (see "Session 2"); session 3 added the Lebanon cities and the skills.sh audit (see "Session 3"). Nothing is committed. All work is in the working tree on `main`; run `git status` to see it (about 70 changed or new files).

## Resume prompt

Paste this into a new session from the repo root:

> Continue the Hobbi UI/UX pass from `docs/UI-UX-Handoff.md`. Read that file, then `docs/UI-UX-Improvement-Plan.md`, `docs/UI-UX-Changelog.md` and `docs/UI-UX-Test-Report.md`. Start with "Next steps" in the handoff, in order. Don't commit unless I ask. Start services only as the handoff describes, and stop them when you finish.

## Documents

| File | What it is |
|---|---|
| `docs/UI-UX-Audit.md` | Audit of the code against the research report (findings F1–F20, met items M1–M11) |
| `docs/UI-UX-Improvement-Plan.md` | Prioritised plan (P0–P5) and decisions D1–D9; approved with the defaults |
| `docs/prototypes/hobbi-ux-direction.html` | Approved prototype (also published privately at https://claude.ai/artifact/WNWczDpLH8dN7Zksa3upgM). It still shows the batch-approval capacity guard that was later dropped. |
| `docs/UI-UX-Changelog.md` | What was built, by area |
| `docs/UI-UX-Test-Report.md` | Test results, current as of 2026-12-27 |
| `docs/UI-UX-Skills-Audit.md` | Session 3: skills installed, findings M1–M25 and W1–W25 with status, and the visual items awaiting approval |
| `docs/UI-UX-Handoff.md` | This file |

The research report itself is not in the repo. It came from the chat as `deep-research-report (2).md`.

## Status

**Done and tested:**
- **P0:** `GET /v1/me/participation` and `participationAction()`.
- **P1:** web and native.
  - The activity page and cards show the explorer's own state.
  - "Why verified?" explanation.
  - Discover filter rail or sheet, applied-filter chips, sort, and the "choose an area" fallback.
  - Next up on Bookings.
- **P2.1–P2.4:**
  - Offline ticket in secure storage.
  - Offline strip.
  - Roster count and name search.
  - "Mark absent" as undo.
  - Camera scan mode.
- **P3:**
  - `GET /v1/clubs/{clubId}/sessions`.
  - Today on the mobile dashboard and a Today card on web.
  - Web Sessions week view (C27).
  - Batch approve and reject on web.
- **P4:** admin case beside the queue, age display, and clearer suspension wording.
- **P5:**
  - axe in Playwright, with 5 accessibility fixes.
  - Explorer tab order: Discover · Bookings · Community · Messages · Profile.
  - Matrix, inventory and navigation docs updated.

**Where it stopped:** right after fixing and verifying the offline ticket. The advisor's final review found three problems, all fixed:
1. **Cold start offline signed the person out.**
   - Root cause: the root gate needed `/v1/me` to succeed.
   - Fix: `apps/mobile/src/app/_layout.tsx` now shows `OfflineStart` (`src/features/offline-start.tsx`), a list of saved tickets that opens one inline. It stays on screen until the account loads.
2. **The saved-copy notice was hidden when the phone was online but the API was unreachable, and "Available offline" was claimed even when saving failed.**
   - `saveTicket` now returns `stored`.
   - Only a small projection of the ticket is stored (`TicketCopy` in `src/lib/offline-tickets.ts`).
   - The card is shared: `src/features/ticket-card.tsx`.
3. **"Attended, write a review" appeared before the session for people checked in early.**
   - `participationAction` now needs `session.started`.
   - Unit test added; api-client has 71/71 passing.

Verified after those fixes:
- New Maestro journey `.maestro/offline/run.mjs` passes on iOS. It saves the ticket online, stops the API, starts the app cold, and opens the ticket from the phone.
- J1 rerun passes on iOS.
- Mobile typecheck and lint pass.

## Session 2 (2026-12-27): re-verified and follow-ups done

Still nothing committed. Steps 1–3 of the first handoff are done; results are in `UI-UX-Test-Report.md`.

- **Re-verified:**
  - typecheck, lint and unit tests (367);
  - `ux-enhancements` 9/9;
  - the full web suite: 158 passed and 2 failed (J7) before the fixes; 160 passed, 0 failed and 8 skipped after;
  - Maestro on Android: `j1`, `club`, `j4` and `offline`, with `j1` run again after the batching change;
  - Maestro on iOS: `club`, `j4`, `location`, `j1` and `offline`.
- **Fixed:**
  - Discover participation is now read in batches of 50 or fewer (`participationBatches`).
  - The admin reports tabs no longer overflow a phone; the overflow predates the pass.
  - J7's queue helper used an unbounded "Load more" click (test only).
  - On Android, Maestro's `stopApp` then `openLink` race in `offline/cold-start.yaml` (test only).
- **Docs:** changelog, test report and `.maestro/README.md` (the `offline` row) are updated.
- **Prototype:** left as a historical record. The changelog documents the dropped capacity guard.

## Session 3 (2026-12-27): Lebanon cities and the skills.sh audit

Paused at the user's request. Nothing is committed and all services are stopped.

**Lebanon.** Hobbi's launch market is Lebanon.
- `searchAreas` (`packages/i18n/src/areas.ts`) now lists Beirut, Tripoli, Batroun, Byblos, Jounieh, Sidon, Nabatieh, Tyre, Zahle and Baalbek.
- The web area test picks Beirut, with a venue seeded in Hamra (`BEIRUT` in `apps/web/e2e/support/seed.ts`). Verified: location and ux-enhancements, 15/15.
- Phone examples now use +961.
- Other test seeds still use Budapest, `Europe/Budapest` and EUR. The user hasn't said yet which currency clubs price in by default.

**Skills.** The user asked to apply every skill on skills.sh's mobile and design topics. See `docs/UI-UX-Skills-Audit.md` for the full record.
- Five new skills were installed globally in `~/.claude/skills`, pinned, with no scripts run: `vercel-react-native-skills`, `vercel-composition-patterns`, `expo-native-ui`, `expo-data-fetching` and `expo-upgrade`.
- Nine of the listed skills were already installed.
- Four were skipped, with reasons: Sleek, extract-design-system, canvas-design and expo-tailwind-setup.
- Two read-only audits used them: 25 mobile findings (M1–M25) and 25 web findings (W1–W25).

**Fixed (non-visual, uncommitted):**
- **Mobile:**
  - **M1:** a 5xx counts as "can't reach Hobbi" for the root gate and the saved ticket.
  - **M4:** tickets are saved app-wide, and index writes are serialised.
  - **M5:** Requests and Settings act on the selected club, no longer the first one.
  - **M6:** activity card screen-reader label.
  - **M8:** sheets move inputs above the keyboard.
  - **M10:** per-offer spinner.
  - **M11:** camera off when the roster isn't on screen.
  - **M15:** image `cacheKey`.
  - **M17:** cached `Intl` formatters.
  - **M21:** `hitSlop`.
  - **M23:** story tap zones, and no auto-advance under a screen reader.
- **Web:**
  - **W1:** search focus ring.
  - **W3:** localised Close.
  - **W4:** one current nav item.
  - **W10:** DST-safe week view and Today card.
  - **W11:** IME and alert in messages.
  - **W16:** lazy images.
  - **W18:** like button name.
  - **W21:** skeleton role.
  - **W22:** one `h1`.
  - **W23:** wordmark and 404 links.
  - **W24:** RTL send icon and +961.
  - **W25:** ticket input.
- **Tests:**
  - J6's moderation-case lookup follows the cursor, because the shared database has more than 100 open cases.
  - J1's request flow skips `hideKeyboard` on iOS: Send now sits above the keyboard, and the gesture pressed it.

**Verified after those fixes:**
- typecheck, lint (0 problems) and unit tests (367);
- full web suite: 158 passed and 2 failed (J6, from the case lookup above), 8 skipped. J6 then passed 3/3 on rerun;
- Maestro on iOS: `club`, `j4` and `j1` (after the flow fix).

**Not yet verified:**
- **Android `j1`:** interrupted while in its last flow, `explorer-review`. The four flows before it passed.
- **`offline` on both platforms:** not rerun. This one matters: M1 and M4 changed the root gate and ticket saving, so run it last on each platform (it stops the API).
- **Native docs:** the test report and changelog don't include session 3 yet. The audit doc has the statuses.

## Next steps

1. **Finish verifying session 3.**
   - Run Maestro `offline` on iOS and Android, last on each, restarting the API between them.
   - Run Android `j1` once.
   - Run iOS `j2` and `location`, which use Discover and the activity card label (M6).
   - Then add session 3 to `UI-UX-Test-Report.md` and `UI-UX-Changelog.md`.
2. **Decisions for the user.**
   - Approve or reject the visual items in `UI-UX-Skills-Audit.md` §4: motion, club cover and logo, hero art, language switcher for visitors, 44 px inputs, retry states, tab badges, and the booking bar. `bolder` and `quieter` are alternatives; pick one or neither.
   - Default currency for clubs (USD or LBP), and whether to move the test seeds from Budapest to Lebanon.
   - Commit when ready. `pnpm openapi:check` stays red until the regenerated `apps/api/openapi.json` and `packages/types/src/openapi.ts` are committed; that's expected.
   - Rotate the e2e password (`~/.config/hobbi/e2e-password`). Maestro stores each flow's env, including the password, in plain text in `~/.maestro/tests/*/commands.json`. Reading one of those files exposed it in session 2's tool output.
3. **Planned, not built** (details in `UI-UX-Skills-Audit.md`):
   - Mobile: M2 (cold-start timeout), M3 (show the saved ticket first; product decision), M7 (FlatList), M9, M13, M14, M16, M20, M24 (needs `expo-image-manipulator`).
   - Web: W5 (page titles), W7 (field errors), W8 (confirm dialogs), W12 (tab labels), W13, W17, W19.
4. **Optional rechecks.** Watch for the intermittent Android tab behaviour right after sign-in (test report, "Intermittent").
5. **Not done from the brief.** These need their own audit and plan before any build:
   - Community feed and stories, messaging, notification priorities, the review flow.
   - Onboarding, club registration, activity creation, and the "this session / this and future / all" edit scope.
   - Campaigns, analytics, exports.
   - Admin verification, appeals and audit-log screens.
   - Deferred by D6–D8: the offline check-in queue with an idempotency key (P2.5), the exact pending count (P3.5, revisits FD-13), the map (D7), and scoped restrictions (D8).

## How to run things

All services were stopped at handoff. `offline/run.mjs` stops the e2e API on :3012, so run it last or restart the API afterwards. To resume testing:

```bash
docker compose --profile storage up -d          # Postgres :5433 and MinIO :9000 (dev only)
pnpm --filter api build
E2E_PASSWORD="$(cat ~/.config/hobbi/e2e-password)" node scripts/e2e-api.mjs   # e2e API :3012 (background)
# Web e2e
cd apps/web && NEXT_PUBLIC_API_URL=http://localhost:3012 NEXT_PUBLIC_DEV_GALLERY=true pnpm build && pnpm start --port 3000
E2E_API_URL=http://localhost:3012 E2E_PASSWORD="$(cat ~/.config/hobbi/e2e-password)" pnpm e2e
# Native (from apps/mobile)
EXPO_PUBLIC_API_URL=http://localhost:3012 npx expo start --port 8081
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
E2E_PASSWORD="$(cat ~/.config/hobbi/e2e-password)" node .maestro/<journey>/run.mjs --device <udid|emulator-5554> --app-id <host.exp.Exponent|host.exp.exponent>
# Android: ~/Library/Android/sdk/emulator/emulator -avd Pixel_9_Pro, then adb reverse tcp:8081/3012/9000
```

- Never print the e2e password or process arguments.
- On iOS the simulator is the iPhone 17 Pro, UDID `B33112D7-9E8A-4AC3-A699-BD09C9CB5A10`.
- Single Maestro yaml flows read `PASSWORD`. Export it first; don't expand it inline in the same command.

## Session 6 (2026-12-30): the Hobbi prototype applied

Branch `feat/prototype-ui` (from `feat/stitch-screens`, PR #2), nothing committed, all services stopped. The design source is now the "Hobbi prototype" Design artifact (FD-16, replacing Stitch). Details: `UI-UX-Changelog.md`, "The Hobbi prototype applied". Results: `FRONTEND_TEST_RESULTS.md`, top section.
- **Tokens and shared parts** for both apps, including the new Schibsted Grotesk headings (`@expo-google-fonts/schibsted-grotesk` on native) and a blue `info` tone.
- **8-character ticket codes** (FD-17): migration `0016_ticket_code_per_session`, applied so far to `hobbi_e2e` only. Run `pnpm --filter api db:migrate` for the dev database. Old 26-character codes still check in. No independent security review was done.
- **Screens:** the Discover agenda (both apps; one row per activity at its next session; Nearest keeps distance order), web E07 day blocks, the E09 ticket, C03 today-first, C10 chips, the C11 tally, and a text-only sidebar.

**Left open:**
- Arabic and light-appearance checks on the phone.
- Android.
- The native flows not run (see the test results).
- Commit the regenerated OpenAPI files: `pnpm openapi:check` reports drift until then.

## Session 5 (2026-12-30): Session 4 finished

Still on `feat/stitch-screens`, nothing committed, all services stopped.
- **Web:** J7's locator is scoped to the thread. The production build was run against the e2e API, and the full Playwright suite passed on all three projects (160 passed, 8 known skips, 0 failed).
- **Mobile:** E09, C10, C11, C07 and C08 were rebuilt to the Stitch layouts, with every Maestro text and ID kept. See `UI-UX-Changelog.md`, "Stitch screens, one by one (mobile)".
- **Maestro:** `club`, `j4`, `j1` and `offline` (last) pass on iOS. `offline` first failed on the taller ticket card, which was then fixed. `explorer-extra` also passes (E08's calendar code moved into `features/calendar.ts`).
- **Results:** `FRONTEND_TEST_RESULTS.md`, top section.

**Left open:**
- Android Maestro, `j3` (it also uses C07/C08) and the other native journeys were not run.
- The new mobile screens were not looked at in Arabic or in light appearance.
- C08 on native still has no cover image (it never had one; see the matrix).

## Session 4 (2026-12-29): Stitch screens one by one — stopped at the user's request

Branch `feat/stitch-screens` (from `main`), nothing committed, all services stopped. What changed is in `UI-UX-Changelog.md` ("Stitch screens, one by one (web)").

**Done (web):** E03, C10, C03, C08, AD09, AD10, E24, E18/E19 and C18 rebuilt to the Stitch layouts and checked by screenshot at desktop and phone width. Also a fix across the app: `buttonVariants()` merges classes with `cn`. `pnpm typecheck` and `pnpm lint` pass, and `check-screen-matrix` passes.

**Not finished:**
1. **Web e2e on the production build** was stopped at 59/168 with one failure. J7 (`journey-safety.spec.ts:150`) fails because, on desktop, the inbox pane shows the same text as the thread. Scope the assertion to the thread: `page.getByTestId('thread').getByText('Answer me right now.')`. Then rerun the full suite (all 3 projects).
   - Fixed after the dev-server run, not yet rerun: J4's duplicate status badge on C10.
   - The dev-server failures ("Could not validate … instant navigation") are dev-only console errors; ignore them unless they appear on the production build.
2. **Mobile (not started; no mobile file was edited):** E09, C10, C11, C07, C08 in the Stitch project *Hobbi — Mobile Explorer Enhancements*.
   - **Constraints:**
     - Keep Maestro's texts and IDs. j4 asserts `Note: …` and `Phone: …` and uses the phone line to find the alert. Don't add a "Rejected" chip on C10, because it would make j4's `.*Rejected` check always pass. j1 taps the "Approved" filter by text.
     - C11 may show "Excused" (the API has `excused`).
     - E09: no new dependencies without approval (no clipboard or calendar module). Directions can use core `Linking`.
   - **Baseline:** j1 on iOS was interrupted before finishing, so take the "before" screenshots again.
3. **Docs:** update the "not yet compared" sentence in `FRONTEND_TEST_RESULTS.md` (line 7) and add this session's results once the suite has run.

**Screenshot helper:** a temporary Playwright spec (`docs/prototypes/stitch-shots.spec.ts.txt`) seeded data and screenshotted each web screen. It was never committed and was deleted on 2026-12-30.

### Resume prompt

> Continue the Stitch screen pass on branch `feat/stitch-screens` from `docs/UI-UX-Handoff.md`, "Session 4". Use Stitch (MCP `stitch`) as the design source.
>
> First finish the web slice:
> 1. Fix the J7 locator.
> 2. Build the web app for production against the e2e API.
> 3. Run the full Playwright suite on all three projects and fix what fails.
>
> Then do the mobile screens E09, C10, C11, C07, C08:
> - Compare each against the running app in the iOS simulator before and after.
> - Keep Maestro's texts and IDs.
> - Verify with Maestro `club`, `j4`, `j1`, and `offline` last.
>
> Update `FRONTEND_TEST_RESULTS.md` and the changelog. Don't commit unless I ask.
