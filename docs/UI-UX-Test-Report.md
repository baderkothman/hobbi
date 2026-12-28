# UI/UX Test Report

The research-driven UI/UX pass, 2026-12-26, re-verified on 2026-12-27 after the final fixes. What changed is in [UI-UX-Changelog.md](UI-UX-Changelog.md). Every result below was run locally on this machine against the isolated e2e API (`scripts/e2e-api.mjs`, port 3012, database `hobbi_e2e`), with local Postgres and MinIO from `docker compose`.

## Results (2026-12-27, final)

| Check | Command | Result |
|---|---|---|
| Typecheck (all workspaces) | `pnpm typecheck` | ✅ 13/13 tasks |
| Lint (all workspaces) | `pnpm lint` | ✅ 0 errors. 4 warnings, all pre-existing in API files this pass didn't touch. |
| Unit tests | `pnpm test` | ✅ 367 tests: validation 200, api-client 77 (14 `participationAction` cases, including "checked in early, before the start", and 3 for `participationBatches`), api 64, design-tokens 19, i18n 7 |
| Screen matrix | `node scripts/check-screen-matrix.mjs` | ✅ 195 of 195 operations mapped |
| Web Playwright, full suite, after the fixes | `pnpm --filter web e2e` (chromium-desktop, chromium-mobile, webkit-desktop) on a fresh build | ✅ **160 passed, 0 failed, 8 skipped by design** (rate-limit and WebKit cookie skips, G-21). The first full run of the day, before the fixes, had 158 passed and 2 failed (J7 on both Chromium projects; see defects). |
| Web Playwright after the fixes, on a fresh build | `ux-enhancements`, `location`, `journey-safety`, `foundation`, `public-pages`, `journey-booking`, `journey-waitlist`, `admin-console` | ✅ 95 passed, 0 failed, 4 skipped by design |
| `ux-enhancements.spec.ts` (with the new attended rule) | 3 tests × 3 projects | ✅ 9/9, before and after the fixes |
| Admin reports at phone width | one-off Playwright probe, Pixel 7, en and ar | ✅ The page is 412 px wide at a 412 px viewport (it was 454 px before the fix) |
| Discover participation after several "Load more" pages | one-off Playwright probe, explorer, 4 pages | ✅ Reads went out in batches of 20 and 6, then 40, then 50 and 10, then 30. The largest was 50, and together they covered all 80 sessions. The full batch was not fetched again when the next page loaded. |
| Accessibility (axe, WCAG 2.0, 2.1, 2.2 A/AA; serious and critical fail the test) | inside `ux-enhancements.spec.ts` | ✅ No serious or critical violations on the activity page (en, ar), Discover (ar), Bookings, club Sessions, club Requests and admin Reports |
| Native, iOS 26 simulator (iPhone 17 Pro, Expo Go) | Maestro: `club`, `j4`, `location`, `j1`, `offline` | ✅ all passed (`location`, `j1` and `offline` after the Discover batching change) |
| Native, Android emulator (Pixel 9 Pro, Expo Go) | Maestro: `j1`, `club`, `j4`, `offline` | ✅ all passed. `j1` passed on its second run and `offline` on its third, after a fix to the test flow; see "Intermittent" below. `j1` was run again after the Discover batching change and passed on the first try. |
| Contract drift | `pnpm openapi:check` | ⚠️ Fails until the regenerated `openapi.json` and `packages/types` are committed. The regeneration is current. **Not run against a commit.** |

Earlier runs on 2026-12-26 (before the final fixes) also passed: API e2e 278/278 across 22 files, OpenAPI completeness and contract, Maestro `j2`, `arabic-dates` and `rtl-language` on iOS, and `location` on Android. Those weren't rerun because nothing they cover changed.

## Defects found and fixed during testing

| Defect | Found by | Fix |
|---|---|---|
| A cold start without a connection signed the person out, because the root gate needed `/v1/me` to succeed. | Advisor review, then Maestro `offline` | The app shows the offline start screen with the saved tickets until the account loads. |
| The saved-copy notice was hidden when the phone was online but the API was unreachable, and "Available offline" was shown even when saving had failed. | Advisor review | `saveTicket` returns `stored`, and only a small projection of the ticket is saved. |
| "Attended, write a review" showed before the session started for people who checked in early (check-in opens an hour before). | Advisor review | `participationAction` requires `session.started`; unit test added. |
| Discover asked for participation on at most 50 sessions, so after a few "Load more" pages later cards showed no state. | Handoff follow-up | One read per batch of 50 or fewer (`participationBatches`), with picks and results as separate groups so "Load more" adds a batch instead of refetching all of them. |
| Admin reports was 438 px wide on a 412 px phone (5 status tabs), so the page scrolled sideways. In the full suite this made J7's "Load more" click land on report rows on chromium-mobile. This predates the pass; it only showed once the shared queue needed a second page. | Web full suite (J7, chromium-mobile) | The tab row scrolls inside its own box. |
| J7's queue helper could wait the whole 180 s test timeout: it clicked "Load more" while the button was disabled, and the button was removed after the last page. J6 had the same helper with the fix; J7 didn't. | Web full suite (J7, chromium-desktop) | Bounded click and retry, as in J6. |
| On Android, Maestro's `openLink` straight after `stopApp` sometimes leaves the home screen: Expo Go closes the new launch while its old activity is still exiting. The app itself starts correctly offline (checked by hand with the API stopped). | Maestro `offline` on Android | `cold-start.yaml` opens the link once more on Android if the app didn't come up. |
| The club dashboard's Today section loaded after the rest of the screen, so content shifted and a tap meant for "Reviews" opened a session roster. | Maestro `club` on iOS | Today's sessions load with the dashboard, so nothing moves under a finger. |
| Account button: its accessible name ("Account") didn't contain its visible text (the initials). | axe | Visually hidden name; the initials are decorative. |
| Inactive tab text contrast was 3.5:1. | axe | Muted token, 4.69:1. |
| Filter tabs had `aria-controls` pointing at panels that don't exist. | axe | Removed in the shared trigger. |
| The loading skeleton had `aria-label` without a role. | axe | `role="status"`. |
| The requests "All sessions" link contrast was 4.17:1. | axe | Strong accent, 6.17:1. |
| Batch approval had a capacity guard in the plan, although pending requests already hold their seats. | Code review during implementation | Guard dropped; documented. |
| The Maestro `arabic-dates` flow tapped a Settings tab explorers no longer have. This predates this pass. | Maestro | The flow now goes through Profile → Settings. |

## Intermittent, not fixed

Both happened on Android right after sign-in, and both passed on rerun.

- **J1, first run:** the app showed Bookings and then Profile with no tap recorded, so `discover-q` wasn't found.
- **`offline`, first run:** a `tapOn: Bookings` registered on the tab but the screen stayed on Discover. A manual tap a minute later worked.

The cause wasn't found, and no app code navigates to those tabs on its own. **Main suspect: this pass's explorer tab reorder** (Bookings moved to second place) on the Android native tab bar. Both happened on the first Android runs after it; the docs don't say whether yesterday's Android runs came before or after the reorder. If it recurs, treat it as a possible regression and check the native tab bar's first interaction after sign-in.

## Not tested, or limited

- **Camera QR scanning:** simulators have no camera. Scan mode was checked only up to the camera permission and viewfinder. Real-device scanning is **not verified**.
- **Offline ticket:** verified on iOS and Android with the **API stopped** (the server can't be reached; the device's network stays on). That is the path the root gate and the ticket screen take. A device with its network actually turned off (airplane mode) wasn't tested; `expo-network` then also reports offline, which only changes the strip's wording.
- **Haptics and VoiceOver/TalkBack announcements** for check-in results: not checked with a screen reader.
- **Android Arabic flows** (`arabic-dates`, `rtl-language`) and **Android J2** weren't run; they ran on iOS only.
- **Native Arabic RTL layout** can't flip in Expo Go (G-13), so native RTL was checked only to the restart notice and the Arabic copy.
- **Web dark mode and reduced transparency** weren't covered by axe (it ran in the default light theme).
- **Usability testing with real users** (the report's test plan): not done. These are engineering checks, not usability validation.
- The admin split view was tested by opening `?case=` directly. Clicking a row was not exercised end to end, because the shared e2e database has a long queue.
- The area list is the Lebanese cities (2026-12-27). The web area test picks Beirut, with its venue seeded in Hamra (`BEIRUT` in `e2e/support/seed.ts`). Other e2e seeds still use Budapest venues and `Europe/Budapest`. That doesn't affect the tests, but they don't reflect the market.
- The grey gear that floats at the top right in Android screenshots is Expo Go's developer-tools button, not part of the app. It also shows on the offline start screen, which has no header.
