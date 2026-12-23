# WebSocket (Socket.IO) Events

Status: **Phase 1 draft, awaiting approval** (2026-12-23). Design decision D-008.

Realtime is a **delivery channel only**. Every write still goes through REST, so validation, authorization, idempotency and auditing are handled in one place. Delivery is at most once. After a reconnect, clients catch up through REST: `messaging.listMessages` with a cursor, and `notifications.list`.

## Connection

| Item | Value |
|---|---|
| URL | Same host as the API, Socket.IO path `/socket.io`, namespace `/realtime`. For example, `io("https://api.example.com/realtime", …)` |
| Transports | WebSocket, with HTTP long-polling as a fallback |
| Web authentication | Session cookie `__Host-sid`, sent with `withCredentials: true`. The `Origin` must be in `CORS_ORIGINS` (configured as the auth package's `session.trustedOrigins`). Cross-origin handshakes from any other origin are anonymous, and are rejected. |
| Native authentication | `io(url, { auth: { token: "<access JWT>" } })` |
| Handshake check | Runs in `server.use()`, registered synchronously in `afterInit()`, **before** any event is processed. Missing, invalid or expired credentials, or a suspended account, are rejected with a `connect_error` whose `data.code` is `UNAUTHORIZED`. |
| Token expiry | The server disconnects a native socket when its access token expires, with reason `token_expired`. The client refreshes through REST and reconnects. |
| Revocation | When a session or token is revoked (logout, revoke, password change, suspension), the server emits `session.revoked` and disconnects every socket bound to it. |
| Limits | Payloads are capped at 16 KB (`maxHttpBufferSize`), and each socket may send at most 20 events per 10 s. Repeated invalid events lead to a disconnect. |

## Rooms (joined by the server only)

| Room | Members | Joined |
|---|---|---|
| `user:{userId}` | Every socket of that user | On connect |
| `club:{clubId}:inbox` | Sockets of staff in that club who hold the `messaging` permission | On connect, for every club the user staffs with that permission. Recomputed when permissions change; a removed manager is evicted at once (BR-CLB-4). |

Clients **cannot** join rooms. There are no client-requested subscriptions, so a socket can never subscribe to another user's or another club's events.

## Client → server events

| Event | Payload (Zod, `@hobbi/validation/realtime`) | Ack | Purpose |
|---|---|---|---|
| `ping` | `{}` | `{ serverTime }` | Liveness and clock skew. |

That is deliberately the only client event. Typing indicators and presence are not in the brief, so they are left out. Any other event name is rejected with `{ error: { code: "UNKNOWN_EVENT" } }` and counts against the invalid-event limit.

## Server → client events

Every payload has the shape `{ "type": "<event>", "occurredAt": "<ISO-8601>", "data": { … } }`. The `data` part is validated against its Zod output schema before it is emitted.

| Event | Rooms | `data` | Triggered by |
|---|---|---|---|
| `message.created` | `user:{id}` of every user participant, including the sender so their other devices stay in sync; `club:{id}:inbox` for a club participant | `{ conversationId, message: MessageResponse }` | `messaging.sendMessage`, `messaging.broadcastToParticipants` |
| `conversation.read` | the other participant's rooms | `{ conversationId, reader: { userId } \| { clubId }, lastReadMessageId, readAt }` | `messaging.markConversationRead` (read indicators) |
| `conversation.updated` | the caller's own rooms | `{ conversationId, muted, unreadCount }` | mute or unmute, read, a new message |
| `notification.created` | `user:{id}` | `{ notification: NotificationResponse }` | Any notification producer (BR-NTF-2) |
| `unread.counts` | `user:{id}` (also sent once on connect); for staff, also `club:{id}:inbox` scoped to that club | `{ notifications: number, conversations: number, clubId?: uuid }` | Any change to an unread count |
| `session.revoked` | the affected sockets | `{ reason: "logout" \| "revoked" \| "password_changed" \| "suspended" }` | auth and admin actions |

Payloads never include phone numbers, emails or media URLs. Media is fetched through `media.get`, which signs the URL when the media is requested.

## Delivery and ordering

- Events are emitted **after the database transaction commits**, through after-commit hooks. A client never receives an event for a write that was rolled back.
- Ordering within one conversation follows `messages(created_at, id)`. Clients deduplicate by `message.id` and `clientMessageId`.
- Muted conversations still receive `message.created`, so the open view stays live. Muting suppresses push notifications only (BR-MSG-7).
- Blocked users receive no events from each other: the participant check is re-run when the event is emitted.

## Scaling beyond one instance (not enabled)

A single API instance is assumed. Running several instances needs:

1. A Socket.IO adapter for cross-instance emits. One option is `@socket.io/redis-adapter` on a TCP Redis, such as Upstash with a TLS Redis URL; Upstash's REST-only access is **not** compatible. The other is `@socket.io/postgres-adapter` on a **direct**, non-pooled Neon connection, because `LISTEN` and `NOTIFY` don't work through PgBouncer in transaction mode.
2. Sticky sessions at the load balancer if long-polling stays enabled, or a WebSocket-only transport.
3. Revocation fan-out sent through the same adapter.

These are documented infrastructure prerequisites (D-008, D-009). Nothing in v1 requires Redis.

## Tests (Phase 4)

These use `socket.io-client` against a real Nest app and the `hobbi_test` database:

- A handshake is rejected with no credentials, an expired token, a suspended user, or a foreign `Origin`.
- `message.created` reaches both participants and the club inbox room. It never reaches a third user or a manager of another club.
- A removed manager is evicted from the inbox room immediately.
- Unknown and malformed events are rejected, and the socket is disconnected once the limit is exceeded.
- A revoked session disconnects its sockets.
