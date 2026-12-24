# Component System

Status: **Approved 2026-12-24** (decisions FD-01 to FD-14 in [DECISIONS.md](DECISIONS.md) Part C).

- Web components live in `apps/web/src/components`: shadcn/ui primitives in `ui/`, and Hobbi variants in `glass/` and `features/`.
- Native components live in `apps/mobile/src/components`.
- Only tokens (`@hobbi/design-tokens`), contracts and pure helpers are shared.
- Materials are defined in [LIQUID_GLASS_CAPABILITY_MATRIX.md](LIQUID_GLASS_CAPABILITY_MATRIX.md) §3, and the status colours in [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md) §6.

**Conventions:**

- Variants are expressed with `cva` on web and with typed `variant` props on native.
- One teal primary per screen or card (UX law 7).
- Destructive actions use the secondary style, sit at least 8 px from the primary, and are confirmed in a dialog only when they can't be undone (UX law 14).

## 1. Foundations

| Component | Web (base) | Native equivalent | Material | Variants | Accessibility |
|---|---|---|---|---|---|
| GlassSurface | `div` plus material classes | `Glass` (iOS 26: `GlassView`; iOS < 26 and Android 12+: `BlurView`; otherwise opaque) | chrome, regular, thick, opaque, calm | radius `m`, `l`, `xl` | Never holds text below the contrast floor. `data-material` forces opaque. |
| Card | shadcn `Card` | `Card` (Pressable) | calm by default; regular over media | `interactive`, `selected` | The whole card is one link target. Secondary actions are separate buttons. |
| Divider, Separator | shadcn `Separator` | `Divider` | n/a | inset, full | Decorative (`aria-hidden`). |
| Overlay scrim | Radix overlay | `Modal` backdrop | 40% `ink`, or a blur on iOS | n/a | Closes on tap or Esc, except for destructive confirmations. |

## 2. Controls

| Component | Web | Native | Variants | Notes |
|---|---|---|---|---|
| Button | shadcn `Button` | `Button` (Pressable plus haptics) | `primary` (teal), `secondary` (glass regular), `ghost`, `destructive` (coral-ink text on tint-coral), `link`; sizes `s` 36, `m` 44, `l` 52 | Minimum target 44. `loading` keeps the width and sets `aria-busy`. |
| IconButton | `Button size=icon` | `IconButton` | glass chrome, ghost | Has an `aria-label` / `accessibilityLabel`. Mirrored in RTL when directional. |
| SegmentedControl | Radix `ToggleGroup` | `@expo/ui` segmented picker on iOS, a custom one on Android | glass chrome with a tint-teal indicator | Arrow-key navigation on web. |
| TextField, TextArea | shadcn `Input`, `Textarea` plus `Label` | `TextField` | default, error, disabled | The error text is linked with `aria-describedby`. Phone, email and code fields are forced LTR. |
| Select, Combobox | shadcn `Select`, `Command` | Native picker sheet | thick material popover | |
| Checkbox, Switch, Radio | shadcn | `Switch` (RN), custom checkbox | n/a | Switch rows are full-width hit targets. |
| Chip (filter) | `ToggleGroup` item | `Chip` | `category` (category bg/ink), `filter`, `removable` | Selected state uses a check icon as well as colour. |
| DateTime | shadcn `Calendar` plus a time input | Native date and time pickers | n/a | Shows the venue timezone. Arabic uses a Gregorian calendar with localized labels. |
| Search bar | `Input` with an icon in a chrome capsule | `TextInput` in `GlassBar`. On iOS, the header search bar. | n/a | `/` focuses search on web. |

## 3. Navigation and shells

| Component | Web | Native |
|---|---|---|
| Top bar | Sticky chrome glass bar: logo, search, primary nav, notifications, avatar menu (≥ md) | Stack header (large title on iOS, top app bar on Android). Glass on iOS 26. |
| Bottom navigation | Floating chrome capsule (< md for explorer, < lg for club) | `NativeTabs`: system glass on iOS 26, Material on Android, maximum 5 tabs |
| Sidebar | Chrome glass rail (club and admin ≥ lg), collapsible to icons | n/a (club uses tabs plus a More menu) |
| Tabs (in page) | Radix `Tabs` with a glass segmented indicator | Segmented control, or a top tab view |
| Breadcrumb and back | `Breadcrumb` (admin) and a back link at the top start | System back. Android predictive back is enabled after testing. |
| Club switcher | `DropdownMenu` in the sidebar header | Header button opens a sheet |

## 4. Domain components

| Component | Contents | Statuses / variants |
|---|---|---|
| ActivityCard | Cover (category art or approved image), title, club with a Verified badge, when (venue local time), where, price and seats left. At most 5 facts. | `compact` (list), `feature` (hero), `skeleton` |
| ClubCard | Logo, name, Verified, city, follower count where available | `skeleton` |
| SessionRow | Date and time, seats left, a capacity meter, status | scheduled, cancelled (with reason), completed |
| BookingStatusBadge | Label plus icon | pending (yellow), approved (teal), rejected (coral), cancelled (neutral), expired (neutral), and an "Attended" chip that comes from attendance |
| BookingTimeline | Requested → Approved/Rejected → Attended, with the actor and time | Status by `cancelledBy` |
| RequestRow (club) | Explorer name, note, session, Approve or Reject inline, the session's held and free seats | The phone is shown only when approved and returned by the API |
| WaitlistOfferCard | Position or offer, countdown, Accept and Decline | waiting, offered, accepted, declined, expired, left, removed |
| TicketCard | Activity, session, holder, `ticketCode` text (LTR) plus QR (FD-11) | valid, used (from attendance) |
| AttendanceRow | Participant, three-state toggle (present, absent, excused) | Optimistic with rollback |
| MembershipBadge | active, pending, rejected, withdrawn, removed, left | n/a |
| VerificationBadge, SubscriptionBadge | Separate badges (BR-CLB-5) | verification: unverified, pending, needs_info, verified, rejected. Subscription: inactive, active, past_due, canceled. **No plan or upgrade UI.** |
| PostCard | Author or club, body (`bdi`), media grid, like, comment, menu | visibility icon. hidden and removed placeholders. Pinned marker. |
| StoryRing and StoryViewer | Avatar ring and a full-screen viewer | unseen and seen (local), expiry |
| MediaTile and UploadControl | Thumbnail, progress, status | awaiting_upload, uploading, pending_moderation ("Visible to you only until reviewed"), approved, rejected (appeal), failed |
| ConversationRow | Avatar, name, last message, time, unread count, mute icon | read-only when `canSend: false` |
| MessageBubble | mine or theirs, broadcast, system, removed placeholder, read receipt | grouped by sender and minute |
| Composer | Text input, send, character limit | disabled with a reason |
| NotificationRow | Icon by `type`, localized text, time, unread dot | Deep link from `data` |
| ReviewCard and RatingSummary | Stars, text, club reply | n/a |
| DashboardWidget (StatTile, QueueCard) | Label, value, delta or queue link | Built on `opaque` or `calm`, never blurred |
| DataTable | TanStack Table (headless) plus shadcn `Table` | Dense, comfortable. Sticky header. Responsive stacked rows < md. Cursor pagination ("Load more", or Next with a stack of cursors). |
| Chart | Tokens-driven SVG charts (library decided in Phase 3: lightweight, no canvas-only output) | Bar, line, donut. Each chart has a table alternative. |
| ExportButton | Downloads a CSV through a credentialed fetch → Blob | Disabled without `exports.download` |

## 5. Feedback and states

| Component | Web | Native | Notes |
|---|---|---|---|
| Skeleton | shadcn `Skeleton` on calm surfaces | `Skeleton` (Reanimated shimmer; static when reduced motion is on) | Matches the final layout to avoid shift |
| EmptyState | Illustration from the brand arch, a sentence, one action | same | Phrased as an invitation to act |
| ErrorState | Title from the problem `code`, a fix hint, Retry | same | Shows `requestId` behind "Details" |
| OfflineBanner | Chrome bar at the top | same | Polls `health.ready` |
| Alert, Callout | shadcn `Alert` | `Callout` | info (teal), warning (yellow-ink on yellow-100), danger (coral) |
| Toast | `sonner` (shadcn) on a regular glass surface | a custom toast, or `@expo/ui` where it fits | Action toasts are kept by the server: "Request sent" and the like |
| Dialog, AlertDialog | shadcn on a thick glass surface | `Alert` (system) for destructive confirmations; a sheet for forms | Destructive confirmations name the exact target |
| Sheet, BottomSheet | shadcn `Sheet` (side on desktop, bottom < md) | Form sheet (`presentation: 'formSheet'`) with detents | Glass on iOS 26 |
| Popover, DropdownMenu, Tooltip | shadcn on regular glass | Context menu or action sheet | n/a |
| Progress, Meter | `Progress` | `ProgressBar` | Capacity meter shows numbers as well |

## 6. Gallery

`/dev/gallery` (web) and `dev/gallery` (native) render every component above across theme × material × direction × state (see the glass matrix §4). The gallery uses isolated fixtures in `src/dev/fixtures` and is excluded from production builds.
