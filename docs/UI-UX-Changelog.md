# UI/UX Changelog

The research-driven UI/UX pass, 2026-12-26. It implements [UI-UX-Improvement-Plan.md](UI-UX-Improvement-Plan.md) with the default decisions (D1–D9) and fixes findings from [UI-UX-Audit.md](UI-UX-Audit.md). Test evidence is in [UI-UX-Test-Report.md](UI-UX-Test-Report.md).

Brand, tokens, Hobbi glass, the opaque ticket (FD-05) and the Pro-only business model are unchanged. Nothing was committed.

## The Hobbi prototype applied (FD-16, FD-17), 2026-12-30

Branch `feat/prototype-ui` (from `feat/stitch-screens`). The design source is now the interactive prototype "Hobbi prototype" (a private claude.ai Design artifact), recorded as FD-16. The work went in three slices, each checked with the test suites before the next.

**1. Tokens and shared parts (both apps).** `packages/design-tokens/src/tokens.ts`:

| What | Before | Now |
|---|---|---|
| Light ground, surface 2, ink, muted | `#F9FAFB`, `#F4F4F5`, `#18181B`, `#52525B` | `#F4F5F3`, `#ECEFEC`, `#121816`, `#56625E` |
| Lines (hairline, control border) | `#E4E4E7`, `#A1A1AA` | `#DFE3E0`, `#7D8985` (3.3:1 or more on the ground) |
| Dark ground, surface, ink, muted | `#18181B`, `#222225`, `#FAFAFA`, `#D4D4D8` | `#121615`, `#1B201E`, `#F1F4F2`, `#B9C3BF` |
| Teal, hover | `#006B62`, `#00534D` | `#00695F`, `#00524A` (the logo keeps `#006B62`) |
| Waiting badge | filled yellow | yellow tint with dark yellow ink |
| Waitlist, offer, scheduled | neutral or yellow | new blue `info` tone (`blueInk`, `blueSoft`) |
| Focus ring | teal | blue (`#1F6FEB`, dark `#6FA8FF`) |
| Radii | controls 12, cards 12 | controls 10, cards 14, badges 8 |
| Titles | Inter | Schibsted Grotesk; Arabic keeps Noto Sans Arabic |

All pairs are contrast-tested (`tokens.spec.ts`, with a new check for the blue pair). On the web, `next/font` loads Schibsted Grotesk for `h1` and `h2` (`:lang(ar)` falls back to Noto Sans Arabic), the `info` badge has its own variant and icon, and the `theme-color` meta follows the new grounds. On native, `@expo-google-fonts/schibsted-grotesk` (new dependency, two weights) sets text of size xl and above in English, cards are 14 pt and buttons and fields 10 pt, badges have 8 pt corners, and a chosen filter chip is ink, so teal stays for actions. The splash and story viewer grounds changed with the palette.

**2. Short ticket codes (FD-17).** New tickets have 8 characters from an alphabet without I, L, O, 0 or 1 (`apps/api/src/modules/bookings/ticket-code.ts`), unique per session (migration `0016_ticket_code_per_session`). Check-in accepts any case, a hyphen or space in the middle, and the 26-character codes already issued. The validator, the OpenAPI contract and the mobile scanner accept both formats. Both apps show the code exactly as issued, larger now that it is short.

**3. Screens.**

| Screen | Change | Where |
|---|---|---|
| E01 Discover (web and native) | The results are an agenda by day: each activity appears once, under the day of its next session in the venue's time zone (Today, Tomorrow, then the date), as a full-row link with time, title, club, city, price and places left. Sorted by Nearest, the results stay in the API's distance order as one list without day headers. Recommendations shrink to one row (web) or one card (native), so the agenda starts on the first screen. Chosen chips are ink. The "Find clubs" link loses its icon tile. | `components/kit.tsx` (`Agenda`, `AgendaRow`, web and native), `discover/page.tsx`, `(tabs)/discover/index.tsx` |
| E07 Bookings (web) | Each booking row starts with a day block (weekday and date). "Next up" is a plain heading instead of an uppercase label. | `bookings/page.tsx` |
| E09 Ticket (web) | The prototype ticket: status, title and club, icon rows for time range, venue and holder, a dashed tear line with notches, the QR in a white frame and the code large in monospace. | `bookings/[bookingId]/ticket/page.tsx` |
| C03 Club dashboard (web) | Today's sessions and the requests to decide come first; the 30-day figures follow. | `club/[clubId]/page.tsx` |
| C10 Requests (web) | Filter chips instead of tabs (the choice stays in the URL); the explanatory sentence is gone, as on native. | `club/[clubId]/bookings/page.tsx` |
| C11 Roster (web) | A Present, Absent, Excused and Not marked tally replaces the "n of m checked in" bar; the count is still announced to screen readers. | `club/[clubId]/sessions/[sessionId]/page.tsx` |
| Club and admin sidebar (web) | Text-only rows; icons stay on the phone tab bar. | `components/shell/shells.tsx` |

Kept their layouts and changed only through the tokens: E03 (web and native; it already shows the explorer's own state as a badge, one sentence and one action), C12 waitlist (both), and the native screens rebuilt in the previous pass (E09, C07, C08, C10, C11). Explorers see places left but not capacity, so the seat meter appears only on club screens. New strings (`ui.today`, `ui.tomorrow`, `ui.noDate`, and `roster.notMarked` on web) are in English and Arabic in both apps.

## Stitch screens, one by one (mobile), 2026-12-30

Branch `feat/stitch-screens`. The five remaining native screens from the Stitch project *Hobbi — Mobile Explorer Enhancements* were compared against the running app in the iOS simulator (iPhone 17 Pro, Expo Go, dark appearance), before and after, and rebuilt to their layouts. Every testID and every text a Maestro flow matches is unchanged. Elements with no API field behind them were left out rather than faked: C07's booked counts and session dates (those are per session, on C09), C08's cover image, minimum age, level and Free switch, and C11's per-person ticket codes (a ticket code is a bearer secret).

| Screen | Change | Where |
|---|---|---|
| E09 Ticket | A ticket card with a perforated tear line. The top half has the status, the title and club, and icon rows for time, venue and holder. The bottom half has the QR in a white frame and the code in monospace, on one unbroken line because check-in types exactly that code. Below the card: "Available offline" with a check, **Add to calendar** (the booking's `.ics`, the same call as E08; hidden on the device copy, because it needs the API) and **Directions** (a maps search for the venue through core `Linking`, no new module). There is no copy button, because that would need a clipboard module; the code is selectable. At offline start, the intro sentence hides once a ticket is open (its notice says the same), so the QR and the code fit on screen without scrolling. | `features/ticket-card.tsx`, `features/calendar.ts` (new; E08 now uses it too), `features/offline-start.tsx` |
| C10 Requests | Filter pills (Pending · Approved · All) instead of the segmented control. Each card has an initial avatar, the name, a relative time (its accessible label is the full date), and activity · session. The status badge appears only in Approved and All, because in Pending every row is pending. Approve and Reject sit under the text column. The explanatory lead was dropped, as in Stitch. As before: the note is one line with its "Note:" prefix, the Phone line stays above the buttons (J4 tells the alert's Reject from the row's by it), and there is no Rejected filter (J4's `.*Rejected` check would always pass). The Roster link now passes the session's time and activity to C11. | `app/(app)/(tabs)/requests/index.tsx` |
| C11 Session roster | The session's time and activity at the top (when opened from C10; the API has no session read). The code field sits beside its **Check in** button. A Present · Absent · Not marked summary replaces the progress bar (Excused appears when someone is excused). One grouped list where each person has an avatar, their check-in time, and a **Present / Absent / Excused** control (the API has `excused`). "Find by name" appears once there are more than eight people. The stack title stays "Session roster", because it is the iOS back button's name on the waitlist and J4 taps it. Requests and Waitlist stay at the top, and Scan mode is unchanged. | `app/(app)/session/[sessionId]/index.tsx` |
| C07 Activities | "New activity" is a **+** in the header beside the bell (`activity-new`, labelled "New activity"; the empty Drafts state still has the button). The activities are one grouped list: cover or category art, title, category · city, seats per session, and the status badge; "Unpublished by Hobbi" replaces the seats line when an admin unpublished it. The default tab stays Drafts. | `app/(app)/(tabs)/activities/{_layout,index}.tsx` |
| C08 Activity editor | Titled groups: Basics (title, category, description), Where (location), Who (seats with − and + beside the field) and Price ("Amount" and currency, with the payment hint). **Save** stays at the bottom of the form; publishing stays on C09. "Save" instead of "Save draft" once the activity is not a draft, as on web. | `features/activity-editor.tsx` |

New strings are in `apps/mobile/src/i18n/features.ts`, in English and Arabic: `ticket.directions`, `roster.notMarked`, `activities.capacity`, `editor.groups`, `editor.amount`, `editor.fewerSeats` and `editor.moreSeats`.

## Stitch screens, one by one (web), 2026-12-29

Branch `feat/stitch-screens`. Each remaining web screen from the Stitch project *Hobbi — Web (Stitch redesign)* was compared with the running app (Playwright screenshots, desktop and phone width) and rebuilt to its layout. Data comes from the API only: design elements without an API field (activity duration labels, minimum age, level, owner names on moderation cases, zoom controls) were left out rather than faked.

| Screen | Change | Where |
|---|---|---|
| E03 Activity detail | Image in the main column (the overlapping title card hid the category chip); club line, title and an icon fact list (session time range, venue, price with "paid to the club", category); About; sessions as one grouped list (`radiogroup` kept, selected row tinted with a start bar); club card with logo, description and Follow/Following; reviews as a three-column grid with the rating summary beside the title; the booking card shows the chosen session as text (the list stays the only selector) | `app/[lang]/(public)/activities/[activityId]/activity-view.tsx`, `features/reviews/club-reviews.tsx` (`layout="grid"`), `features/club/use-club-follow.ts` (shared with E06) |
| C10 Booking requests | A table on wide screens (person with initial, activity and session range, requested, note, status, actions) that stacks into cards on phones; one checkbox and one status badge per row; a **Rejected** filter | `app/[lang]/(app)/club/[clubId]/bookings/page.tsx` |
| C03 Dashboard | "Dashboard" title with **New activity**; "Needs your decision" lists the four oldest requests with Approve/Reject in place, beside Today (time range, booked, checked in, **Open roster**) | `app/[lang]/(app)/club/[clubId]/page.tsx`, `features/club/use-booking-decisions.ts` (shared with C10) |
| C08 Activity editor | Sectioned cards (Basics, Cover image, Where, Who can book, Price with "Amount"); a sidebar with the activity's status, what it means, and a link to sessions and publishing; "Save" instead of "Save draft" once the activity is not a draft | `features/club/activity-editor.tsx` |
| AD09 Moderation queue | A table (thumbnail, type, file, uploaded, status, Review) with the kind as tabs and the status as a select | `app/[lang]/(app)/admin/moderation/page.tsx` |
| AD10 Moderation case | Preview pane with file type and size; Case details (type, owner account link, uploaded), the owner's appeal, and a history built from the case's own timestamps; decision bar Escalate · Reject · Approve | `app/[lang]/(app)/admin/moderation/[caseId]/page.tsx` |
| E24 Settings | Language and appearance as rows with a filled segmented control; security and blocked people in one grouped list | `app/[lang]/(app)/settings/page.tsx` |
| E18/E19, C18 Messages | Two panes on wide screens (inbox beside the open thread, the thread scrolling inside its pane with the composer at the bottom, a View club/View profile link); one screen per route on phones | `features/messaging/{messages-split,inbox,thread}.tsx` and the four message routes |

**Fix across the app:** `buttonVariants()` now merges its classes with `cn`, as `Button` already did. Links styled as `outline` or `secondary` buttons (about 50 call sites) had been losing their hairline border, because the base's `border-transparent` and the variant's `border-border` both reached the DOM.

New strings are in `apps/web/src/i18n/messages/features.{en,ar}.ts` (both languages). `docs/SCREEN_ENDPOINT_MATRIX.md` lists the new calls on E03 and C03.

## API (additive, no migrations)

| Change | Why | Where |
|---|---|---|
| `GET /v1/me/participation?sessionId=…` (`bookings.participation`). For up to 50 sessions, it returns the explorer's latest booking (with attendance) and latest waitlist entry, including queue position and offer deadline. | F1/F2/F9: surfaces didn't know the viewer's own state. Public activity and session lists stay identical for everyone, so they remain cacheable (plan D6a). | `apps/api/src/modules/bookings/bookings.{controller,service}.ts`, `packages/validation/src/bookings.ts` |
| `GET /v1/clubs/{clubId}/sessions?from&to` (`activities.listClubSessions`). Sessions across all activities in a range of at most 31 days, soonest first, cursor-paginated, with live `pending`, `approved`, `checkedIn` and `waitlist` counts. For staff with `bookings.manage` or `activities.manage`. | F11/F14: no day-of or week view across activities. | `apps/api/src/modules/activities/{activities.controller,sessions.service}.ts`, `packages/validation/src/activities.ts` |
| Regenerated `apps/api/openapi.json` and `packages/types`. | Contract (D-001). | |

Not built (D6 default approved only the first two): an idempotency key on check-ins for an offline scan queue (P2.5), and an exact pending count on the dashboard (P3.5, which would revisit FD-13).

## Shared packages

- `@hobbi/api-client`: `participationAction(session, participation)` maps server state to one badge, one primary action and an optional secondary action. Web and native use the same function. It has a table-driven test covering 14 states. `participationBatches(groups)` splits session ids into reads of 50 or fewer that stay cached as lists grow.
- `@hobbi/i18n`: `searchAreas` is a fixed list of cities with centre points for "choose an area" (no geocoder, G-17). Hobbi launches in Lebanon, so the list is Beirut, Tripoli, Batroun, Byblos (Jbeil), Jounieh, Sidon (Saida), Nabatieh, Tyre (Sour), Zahle and Baalbek, in English and Arabic. Each area is searched within 25 km.

## Explorer

| Change | Web | Native |
|---|---|---|
| The activity page shows *your* state: a badge, one sentence about what happens next, and one action. The action is Request, Join waitlist, View request, View ticket (plus Booking details), Accept or decline an offer (with its absolute deadline), Write a review, or Request again with the reason. Each session in the list shows your badge. | ✅ | ✅ |
| Activity cards show your state (Pending, Approved, Spot offered…) and the distance when a location is set. The state is read in batches of 50 or fewer, the API's limit (`participationBatches` in `@hobbi/api-client`), so it also shows on cards loaded with "Load more". Before, cards after the first 50 sessions had none. | ✅ | ✅ |
| "Verified" on the activity and club pages explains what Hobbi checked. It's a popover on web and a native alert on mobile. | ✅ | ✅ (activity) |
| Discover filters: a persistent rail on wide screens and a sheet with **Show results** on narrow ones. Every applied filter is a removable chip, with **Clear all**. Sort (Soonest / Nearest) appears once a place is set. | ✅ | ✅ (Near me stays one tap away in the toolbar) |
| Location refused or unavailable: "Your location isn't available. You can still search near a place you choose", with *My area* (from the profile, rounded to about 1 km) or a city. | ✅ | ✅ |
| **Next up** on Bookings: an open waitlist offer with its deadline, and the nearest approved session within 48 h with **View ticket**. | ✅ | ✅ |
| **Offline ticket:** approved tickets for the next 14 days are saved in the keychain or keystore (`expo-secure-store`), not AsyncStorage, because the code is a bearer secret. The ticket opens with no connection and says which copy it shows. Saved tickets are removed on cancellation, after the session and on sign-out. | — | ✅ |
| **Offline start.** If the person is signed in but the app can't load their account because Hobbi can't be reached, the app no longer signs them out. It shows the tickets saved on the phone instead (`features/offline-start.tsx`); each opens inline, and the screen stays until the account loads. | — | ✅ |
| Saved tickets keep only what the ticket shows (`TicketCopy` in `lib/offline-tickets.ts`), so each keychain value stays small. `saveTicket` returns `stored`, and "Available offline" appears only when the copy was really saved. The saved-copy notice also shows when the phone is online but the API is unreachable. The ticket screen and the offline start share one card (`features/ticket-card.tsx`). | — | ✅ |
| Offline strip (`expo-network`) on Bookings, the ticket and the roster. Web already had one. | (existing) | ✅ |
| "Attended, write a review" waits until the session has started. Before, someone checked in early saw it before the session began. `participationAction` now requires `session.started`, so web and native both follow the rule. | ✅ | ✅ |
| Explorer tab order is Discover · Bookings · Community · Messages · Profile. The names are unchanged (D2). | ✅ | ✅ |

## Club

| Change | Web | Native |
|---|---|---|
| The dashboard opens on today's sessions (native also shows tomorrow's), each with fill, check-ins, pending requests and waitlist. Actions: Check in, Requests (n), Change or cancel. | ✅ (Today card) | ✅ |
| **Sessions** week view (C27): seven days across all activities with previous and next, live counts, and a link to each roster. It's under Operate in the sidebar. | ✅ | — (today and tomorrow on the dashboard) |
| Roster: a live "12 of 16 checked in" count with a progress bar, and **Find by name**. | ✅ | ✅ (native superseded on 2026-12-30: a Present · Absent · Not marked summary; Find by name above eight people; see "Stitch screens, one by one (mobile)") |
| Roster on mobile: **List** mode checks people in with one tap, and **Mark absent** works as undo. **Scan** mode uses the camera (`expo-camera`, approved in D5, which lifts FD-11's "later"). Results are distinct in words, colour, icon and haptics, and screen readers announce them: checked in (with "Wrong person? Mark absent"), already checked in (with the time), and not valid (with the reason). The camera is requested only when Scan is chosen, and if it's refused the list still works. Typed codes still work. | — | ✅ (since 2026-12-30 each row is a Present / Absent / Excused control; Scan and the result card are unchanged) |
| Requests: select several pending requests (or all shown) and approve or reject them together. The batch runs one request at a time and reports what failed. | ✅ | — |

**Correction to the plan and prototype:** the capacity guard on batch approval was dropped. In Hobbi a pending request already holds its seat (BR-BKG-2), so approving can't overfill a session. The report's warning assumes a different seat model.

## Admin

| Change | |
|---|---|
| The reports queue shows how long each report has waited, highlighted after 48 h. On screens 1280 px and wider, the chosen case opens beside the queue (`?case=`), and each row still links to the case's own page. | `admin/reports/page.tsx`, `features/admin/report-case.tsx` |
| On phones the status tabs scroll in their own row. Before, they were 438 px wide on a 412 px screen and the whole page scrolled sideways. This predates the pass. | `admin/reports/page.tsx` |
| The suspension dialog says the scope: the whole account is suspended, not only the content (signed out, can't book or post until restored). | `features.{en,ar}.ts` |

## Accessibility fixes found by the new axe checks

| Issue | Fix |
|---|---|
| The header account button was named "Account" but showed initials (WCAG 2.5.3, label in name). It was on every signed-in page. | Visually hidden "Account" text; the initials are decorative. |
| Inactive tab text was 3.5:1 on the tab background. | Uses the muted text token (4.69:1). |
| Tabs used as filters pointed `aria-controls` at panels that don't exist. | Removed in the shared trigger (no page renders tab panels). |
| The page loading skeleton had `aria-label` on a plain `div`. | `role="status"`. |
| The "All sessions" link on the requests filter strip was 4.17:1. | Uses the stronger accent (6.17:1). |

## Docs

- `SCREEN_ENDPOINT_MATRIX.md` and `SCREEN_INVENTORY.md` now include C27 and both new operations (195 of 195 mapped).
- `NAVIGATION_AND_USER_JOURNEYS.md` now matches the code: explorer tab order, club tabs, and Today on the dashboard.
- Audit correction: F20 said neither app had a connection banner. The web app already had one (`components/states.tsx`).
- New Maestro journey `apps/mobile/.maestro/offline/run.mjs`: saves an approved ticket while online, stops the e2e API, starts the app cold and opens the ticket from the phone. Listed in `.maestro/README.md`. On Android, the cold-start step opens the link a second time if Expo Go drops the first launch after `stopApp`.
- Web e2e: J7's report-queue helper bounds its "Load more" click and retries, like J6's. Without that, it could wait out the test timeout once the shared queue needed a second page.

## Dependencies

- `apps/mobile`: `expo-network ~58.0.6` and `expo-camera ~58.0.15`, both installed with `npx expo install` and both in Expo Go. `app.json` gains the `expo-camera` plugin with a camera permission message and no microphone.
- `apps/web`: `@axe-core/playwright` (dev).
- `apps/web/src/components/ui/popover.tsx`: the standard shadcn popover on the existing `radix-ui` package.
