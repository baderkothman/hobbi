# UI/UX Skills Audit (skills.sh mobile and design topics)

2026-12-27. The user asked to apply every skill listed on skills.sh under [mobile](https://www.skills.sh/topic/mobile) and [design](https://www.skills.sh/topic/design). This file records:
- which skills were installed or skipped, and why;
- the audit of `apps/mobile` and `apps/web` that used them;
- what was fixed;
- what waits for approval.

It builds on [UI-UX-Audit.md](UI-UX-Audit.md) (F1–F20) and doesn't repeat those findings. Nothing here is committed.

## 1. Skills

The two pages list 21 skills; `sleek-design-mobile-apps` appears on both. Several names on the pages are out of date with their repositories, so the current names are used below.

| Skill on the page | Status | Notes |
|---|---|---|
| frontend-design, web-design-guidelines, ui-ux-pro-max, emil-design-eng | Already installed | Used in the audit. |
| design-taste-frontend, high-end-visual-design | Already installed as `taste-skill` | The repo merged both into `taste-skill`. Used on the public pages only, because it targets marketing pages. |
| polish, critique, bolder, delight, distill, quieter (pbakaus/impeccable) | Already installed as commands of `impeccable` | `audit`, `audit.native` and `critique` were used. `bolder`, `quieter`, `delight`, `distill` and `polish` change the visual direction, and `bolder` and `quieter` point in opposite directions. Applying them is a design decision, listed in §4. |
| vercel-react-native-skills | **Installed** (vercel-labs/agent-skills@18e8440) | Mobile audit lens |
| vercel-composition-patterns | **Installed** (vercel-labs/agent-skills@18e8440) | Web audit lens |
| building-native-ui → `expo-native-ui` | **Installed** (expo/skills@759923e) | Mobile audit lens |
| native-data-fetching → `expo-data-fetching` | **Installed** (expo/skills@759923e) | Mobile audit lens |
| upgrading-expo → `expo-upgrade` | **Installed** (expo/skills@759923e) | Not applied: no SDK upgrade is planned (the app is on SDK 58). |
| expo-tailwind-setup | Not installed | No longer in expo/skills. It would also add a second styling system next to the existing tokens. |
| sleek-design-mobile-apps | Not installed | A client for sleek.design, a paid service. It needs an account and API key, and it sends app briefs to their servers. |
| extract-design-system | Not installed | Copies tokens from a public website and runs an npm CLI plus a Playwright browser download. Hobbi has its own tokens. |
| canvas-design | Not installed | Poster and art generation, not app UI. |

How they were installed:
- The files were copied with `gh api` into `~/.claude/skills/<name>/`. Each folder has a `SOURCE.txt` with the pinned commit.
- All 81 files are Markdown, JSON or YAML, and no installer or script ran.
- The Expo skills tell agents to run `npx --yes @expo/agent-cli@latest`, an unpinned package, and its `feedback` command, which reports to Expo. Neither was run. This repo's own commands are used instead.

## 2. Method

There were two read-only audits, one per app, each using the lenses listed below.
- **Mobile:** vercel-react-native-skills, expo-native-ui, expo-data-fetching, emil-design-eng, ui-ux-pro-max and impeccable `audit.native`.
- **Web:** web-design-guidelines, vercel-composition-patterns, impeccable `audit` and `critique`, frontend-design, ui-ux-pro-max, and taste-skill (public pages only).

Each finding cites a file and line. **Verified** means it was re-read in the code before acting; the rest come from the audit and still need checking before they're built. **NONVISUAL** findings don't change how the app looks. **VISUAL** findings change layout, motion or copy, so they wait for approval.

## 3. Findings

### Mobile (`apps/mobile`)

| ID | Sev. | Class | Finding | Verified | Status |
|---|---|---|---|---|---|
| M1 | High | Non-visual | Server errors (5xx) aren't treated as "can't reach Hobbi". During an outage, a signed-in person sees the signed-out welcome screen, and the ticket skips its saved copy. `isOffline` only accepts `network`. | ✅ | Fixed |
| M2 | High | Non-visual | No request timeout. On a stalled connection, cold start waits on the token refresh and the splash never leaves. | — | Plan: a timeout only on the cold-start restore. A global timeout would also cut off uploads. |
| M3 | High | Non-visual | The ticket waits for the network before showing the saved copy, so on a weak signal the QR sits behind a spinner. | ✅ | Plan (product decision): showing the saved copy first can briefly show a ticket that was cancelled meanwhile. |
| M4 | Med-high | Non-visual | Tickets are saved only after the Bookings tab is opened. The saved-ticket index can lose an entry when saves run concurrently. | ✅ | Fixed |
| M5 | Med-high | Non-visual | Requests and Settings use the account's *first* club, while the dashboard honours the selected club. With two clubs, "Requests (n)" and Approve or Reject act on the wrong club. | ✅ | Fixed |
| M6 | Med-high | Non-visual | `ActivityCard`'s accessibility label replaces its text, so screen readers don't hear the date, price, seats or status. | ✅ | Fixed (label starts with the title, as the journeys expect) |
| M7 | Med-high | Non-visual | Feeds and lists are ScrollView plus `map` rather than virtualised; the community feed mounts up to 10 images per post. | | Plan (refactor) |
| M8 | Medium | Non-visual | The booking, post and story sheets don't move their inputs above the keyboard. | ✅ | Fixed |
| M9 | Medium | Non-visual | The roster shows pending state only for the last tapped row. | | Plan (optimistic cache update) |
| M10 | Medium | Non-visual | Repeated row buttons (Approve, Reject, Check in, Accept…) don't say whose row they're on. Accept's spinner shows on every offer. | ✅ | Spinner fixed (only the tapped offer, others disabled). Labels in plan: each row reads the person's name just before its buttons, and the Maestro journeys tap these buttons by their exact name. |
| M11 | Medium | Non-visual | The camera keeps scanning under the next screen after leaving the roster. | ✅ | Fixed |
| M12 | Medium | Visual | Several screens show errors without a retry, or show a failure as "empty". | | Awaiting approval |
| M13 | Medium | Non-visual | No pull to refresh. Tabs don't refetch on focus, and the 60 s poll runs while the tab is hidden. | | Plan (behaviour) |
| M14 | Medium | Non-visual | The clock is frozen at mount in screens that stay mounted: Next up, Today, and the booking's "ended" state. | | Plan |
| M15 | Medium | Non-visual | Signed image URLs change on every fetch, so expo-image re-downloads them. | ✅ | Fixed (`cacheKey`) |
| M16 | Med-low | Non-visual | Theme and language load after the splash, so dark mode or Arabic can flash. | | Plan |
| M17 | Med-low | Non-visual | `Intl` formatters are created on every call; the polyfill in Expo Go makes them slow. | ✅ | Fixed |
| M18 | Medium | Visual | Content pops in above other content (Next up, For you, the offline strip), and filter changes blank the list. | | Awaiting approval (emil, impeccable `delight`) |
| M19 | Med-low | Visual | Unread counts on the Messages and Inbox tabs | | Awaiting approval |
| M20 | Med-low | Non-visual | Status badges read their glyph ("check mark") to screen readers. | ✅ | Plan: naming the badge "Approved" would compete with the "Approved" filter that J1 and J4 tap by name. Move those flows to test ids first. |
| M21 | Low-med | Non-visual | Chips and segments are 40 pt tall. | ✅ | Fixed (`hitSlop`, no visual change) |
| M22 | Low-med | Visual | Some controls have no pressed state. | | Awaiting approval |
| M23 | Low-med | Non-visual | Story tap zones mirror twice in a right-to-left build, and in Expo Go their labels contradict their actions. Stories auto-advance under a screen reader. | ✅ | Fixed: zones follow the reading direction on a left-to-right row; no auto-advance while a screen reader is on |
| M24 | Low-med | Non-visual | Photos upload at full size, which costs mobile data in Lebanon. | | Plan (needs `expo-image-manipulator`, a new dependency) |
| M25 | Low | Visual | No maximum content width on iPad or in landscape. | | Awaiting approval |

### Web (`apps/web`)

| ID | Sev. | Class | Finding | Verified | Status |
|---|---|---|---|---|---|
| W1 | High | Non-visual | The Discover search box has no visible focus. | ✅ | Fixed |
| W2 | High | Visual | Visitors and the sign-in pages can't switch language. | | Awaiting approval |
| W3 | High | Non-visual | Dialog and sheet close buttons say "Close" in English in Arabic too. | ✅ | Fixed |
| W4 | High | Non-visual | Two nav items are marked current at once (club Dashboard and admin Overview match every child page). | ✅ | Fixed |
| W5 | High | Non-visual | Most pages share the title "Hobbi". | | Plan |
| W6 | High | Visual | Club logo and cover are uploaded but never shown on the public club page. | | Awaiting approval |
| W7 | High | Non-visual | Field errors aren't linked to their inputs, and focus doesn't move to the first error. | | Plan (refactor of `Field`) |
| W8 | Medium | Non-visual | `ConfirmButton` closes before the request finishes, so a failed call loses the typed reason. | | Plan (affects every confirm dialog) |
| W9 | Medium | Visual | Inputs default to 32 px; the club switcher is a small native select. | | Awaiting approval |
| W10 | Medium | Non-visual | The sessions week view drops sessions after a DST change (24-hour steps). The Today card had the same drift. | ✅ | Fixed |
| W11 | Medium | Non-visual | Message threads: Enter sends while an IME is composing, and the send error isn't announced. Opening at the oldest message is a separate item. | ✅ | Fixed (IME, alert); scroll to newest in plan |
| W12 | Medium | Non-visual | Filter tab lists have no accessible name. | ✅ | Plan: 11 lists, each needing an English and Arabic label (two on admin moderation). |
| W13 | Medium | Non-visual | The session picker is radio buttons without arrow keys. | | Plan |
| W14 | Medium | Visual | The mobile booking bar can cover content (fixed 96 px spacer). | | Awaiting approval |
| W15 | Medium | Visual | The landing and Discover heroes are text only. | | Awaiting approval (taste-skill, impeccable `bolder`) |
| W16 | Medium | Non-visual | List images aren't lazy; the activity cover isn't prioritised. | ✅ | Fixed (alt text for post photos in plan, new strings) |
| W17 | Medium | Non-visual | Both languages' message catalogs ship to every page. | | Plan |
| W18 | Medium | Non-visual | The like button's name drops the visible count and flips between Like and Unlike. | ✅ | Fixed |
| W19 | Medium | Non-visual | The shell swaps from visitor to signed-in after first render. | | Plan |
| W20 | Medium | Visual | Declining an offer from the Bookings list has no confirmation (the detail page has one). | | Awaiting approval |
| W21 | Medium | Non-visual | `ListSkeleton` has a label without a role (the earlier fix covered only `PageSkeleton`). | ✅ | Fixed |
| W22 | Low | Non-visual | The admin report case opened beside the queue adds a second `h1`. | ✅ | Fixed |
| W23 | Low | Non-visual | The explorer wordmark links to Settings; the 404 page sends visitors to a signed-in page. | ✅ | Fixed |
| W24 | Low | Mixed | The send icon doesn't mirror in Arabic; letter-spacing on uppercase Arabic; phone examples are Hungarian (+36). | ✅ | Fixed (now +961) |
| W25 | Low | Non-visual | Web roster: name search covers loaded pages only; the ticket input autocorrects. | ✅ | Input fixed; search in plan |

Also noted: `clubs/page.tsx` (public) imports from `features/admin/ui`, so the shared kit isn't the only one.

## 4. Awaiting approval (visual direction)

These change how Hobbi looks or moves. Most map to the impeccable `bolder`, `quieter`, `delight` and `polish` commands, emil-design-eng and taste-skill:
1. **Motion:** short enter and layout transitions with Reanimated, honouring Reduce Motion, plus pressed states on chips and segments (M18, M22).
2. **Club identity:** cover and logo on the public club page (W6).
3. **Public heroes:** art on the landing and Discover heroes, and coloured category chips (W15).
4. **Language switcher** for visitors and the sign-in pages (W2).
5. **Larger default inputs** (44 px) and a styled club switcher (W9).
6. **Error states with retry** on the remaining mobile screens (M12).
7. **Tab badges** for unread messages (M19).
8. **Booking bar** in flow on phones (W14); confirmation for declining an offer from the list (W20); tablet max width (M25).

`bolder` and `quieter` are alternatives. Pick one direction, or neither.
