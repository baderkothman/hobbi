# Navigation and User Journeys

Status: **Approved 2026-12-24** (decisions FD-01 to FD-14 in [DECISIONS.md](DECISIONS.md) Part C). Screen IDs come from [SCREEN_INVENTORY.md](SCREEN_INVENTORY.md).

## 1. Role shells

`accounts.getMe` chooses the shell from `accountType` and `status`:

| Condition | Web | Native |
|---|---|---|
| Signed out | Public site (P01–P03) plus auth pages | Welcome (A01) |
| `status = pending_deletion` | Restricted page (A09) only | Restricted screen (A09) only |
| `explorer` | Explorer shell | Explorer tabs |
| `club` with no clubs yet | Register club (C01) | Register club (C01) |
| `club` | Club shell for the selected club, remembered per device | Club tabs |
| `admin` | Admin console | "Use the web console" plus sign out (FD-03) |

## 2. Primary navigation

| Shell | Phone (native and narrow web) | Tablet and desktop web |
|---|---|---|
| Explorer | Tabs: **Discover**, Bookings, Community, Messages, **Profile** (UX law 12: Discover first, Profile last). Notifications sit in the top bar. | Top glass bar: Discover, Bookings, Community, Messages, plus search, notifications and the avatar menu |
| Club | Tabs: **Dashboard** (opens on today's and tomorrow's sessions), Activities, Requests (badge), Inbox (badge), **Settings** (profile, members, community, reports, audience, campaigns, reviews, analytics, exports, team, subscription, settings, verification) | Glass sidebar grouped as *Operate* (Dashboard, Requests, Activities, Sessions week), *Community* (Inbox, Members, Posts, Reports, Reviews), *Grow* (Campaigns, Audience, Analytics, Exports) and *Club* (Profile, Locations, Team, Verification, Subscription, Settings). Items the viewer lacks permission for are hidden. |
| Admin | Top bar plus a menu drawer | Sidebar: Dashboard, Queues (Verification, Moderation, Reports, each with a count from `admin.getDashboard`), Directory (Users, Clubs, Activities), Monitoring (Campaigns, Subscriptions), Audit log |

**RTL:** the shells mirror. On web the sidebar sits on the right in Arabic, and "back" points right. The tab order follows the reading direction on both platforms.

## 3. Deep links

| Source | Target | Web | Native |
|---|---|---|---|
| Password-reset email | A05 | `/reset-password?token=` → `/{lang}/reset-password` | Opens web (G-09) |
| Invitation email | A07 | `/club-invitations/accept?token=` | Opens web (G-09) |
| Notification `data` | entity screen | e.g. `booking.*` → E08 (explorer) or C10 (club); `waitlist.offered` → E10; `message.received` → E19; `membership.requested` → C14; `verification.decided` → C04; `moderation.decided` → E29; `review.replied` → E21; `activity.unpublished` → C07; `club.suspended` → C03 | Push payload → the same route through `hobbi://` (FD-08) |
| Shared activity or club | E03, E06 | `/{lang}/activities/{id}` | universal link later (G-09) |

## 4. Core journeys

### J1. Discover → request → approval → attend → review (the core loop, UX law 13)

```mermaid
sequenceDiagram
  actor E as Explorer
  participant App
  participant API
  actor C as Club staff
  E->>App: Discover (E01) → activity (E03)
  App->>API: discovery.getActivity, listActivitySessions
  E->>App: Request to book (E04) + optional note
  App->>API: bookings.create (Idempotency-Key)
  API-->>App: 201 BookingView{status: pending}
  App-->>E: "Request sent. The club reviews every request; we'll notify you."
  API-->>C: notification.created (booking.requested)
  C->>App: Requests (C10) → Approve
  App->>API: bookings.approve
  API-->>E: notification.created (booking.approved) → E08 shows Approved + ticket
  E->>App: Ticket (E09) at the venue
  C->>App: Roster (C11) → check in by ticket code
  App->>API: attendance.checkInByTicket
  E->>App: Booking detail → "How was it?" (reviews.create)
```

**Edge states:**

- `SESSION_FULL` → offer the waitlist.
- `BOOKING_EXISTS` → link to the existing booking.
- Rejected → show the reason and similar activities.
- `expired` (no decision) → explain and offer to request again.
- The explorer cancels → confirmation dialog, then "Cancelled".

### J2. Waitlist offer

`waitlists.join` → `notification.created` (`waitlist.offered`) → E10 shows a countdown to `offerExpiresAt` → Accept (`waitlists.acceptOffer` creates the booking, which then follows J1) or Decline. `OFFER_EXPIRED` and `waitlist.offer_expiring` each have their own explicit end state.

### J3. Club onboarding → verification → first published activity

Register an account (club) → C01 register the club → C03 dashboard shows **Verification: Unverified** and **Subscription: status** as separate badges → C04 upload documents (private) and submit → admin AD08 decides (`needs_info` → C04 answer) → C08 create a draft → C09 add sessions or a series → Publish. Publishing before verification gives `CLUB_NOT_VERIFIED`, which is explained inline with a link to C04. The UI never offers an upgrade.

### J4. Booking decisions and the session day (club)

C10 queue (oldest first; filter by session) → Approve or Reject. Pending requests already hold their seats (BR-BKG-2), so approving never fails on capacity; rejecting frees a seat, which is offered to the waitlist → C11 roster on the day: check in by code, mark attendance, send an announcement → C12 offer freed spots to the waitlist.

### J5. Community and messaging

E06 follow and join → E11 feed → E13 post with media (pending moderation shown to the author) → E12 comments. E16 message a person, or E06 message a club → E19 realtime thread, where read receipts come from `conversation.read`. The club side answers from C18 as the club; the staff member's name is never shown.

### J6. Moderation and appeal

An upload goes to `pending_moderation` → admin AD10 approves or rejects → `moderation.decided` → E29 shows "Rejected" with **Appeal** → AD09 lists it under the *appeal* filter → decision.

### J7. Safety

Report from any surface (E27) → the club sees community reports in C16 (resolve or escalate) → admin AD12 dismisses or removes the content → `content.removed` notification. Blocking (E16) removes the person from feeds and messaging, and E26 undoes it.

### J8. Account lifecycle

- **Sign out:** clears the cache, disconnects the socket and unregisters push on native.
- **Expiry:** A08 sign-in again, keeping drafts.
- **Deletion:** E28 password, then the grace period with a restricted session (A09) and a cancel option.
- **Suspension:** the next request or `session.revoked` (`suspended`) shows a neutral signed-out message.

## 5. Back navigation and state

- **Web:** filters, tabs and cursors live in the URL, so back and forward and sharing restore the view. Sheets that change data are routes only where they're deep-linkable (E04 isn't; E10 is).
- **Native:** the stack keeps its scroll position. Form sheets dismiss with a swipe; a dirty form asks first. Android predictive back is enabled once it has been verified.
- **Unsaved drafts** (post composer, activity editor, campaign) are kept per device until they're submitted or discarded.
