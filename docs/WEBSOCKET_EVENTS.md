# WebSocket (Socket.IO) Events

Status: **As built in M8** (2026-12-24). Design decision D-008. Contracts: `@hobbi/validation/realtime`. Code: `apps/api/src/modules/realtime/`.

Realtime is a **delivery channel only**. Every write still goes through REST, so validation, authorization, idempotency and auditing are handled in one place. Delivery is at most once. After a reconnect, clients catch up through REST: `messaging.listMessages` with a cursor, and `notifications.list`.

## Connection

| Item | Value |
|---|---|
| URL | Same host as the API, Socket.IO path `/socket.io`, namespace `/realtime`. For example, `io("https://api.example.com/realtime", …)` |
| Transports | WebSocket, with HTTP long-polling as a fallback |
| Web authentication | Session cookie `__Host-sid`, sent with `withCredentials: true`. The `Origin` must be in `CORS_ORIGINS` (configured as the auth package's `session.trustedOrigins`). Cross-origin handshakes from any other origin are anonymous, and are rejected. |
| Native authentication | `io(url, { auth: { token: "<access JWT>" } })` |
| Handshake check | Runs in `server.use()`, registered synchronously in `afterInit()`, **before** any event is processed. These are rejected with a `connect_error` whose `data.code` is `UNAUTHORIZED`: missing, invalid or expired credentials; a suspended account; an account awaiting deletion (the HTTP pending-deletion interceptor doesn't cover sockets); and a **cookie** handshake from an `Origin` outside `CORS_ORIGINS` (on both transports). **Bearer handshakes are not origin-checked** (since 2026-12-24, G-15): the token isn't an ambient credential, and React Native always sends an `Origin`. An invalid token never falls back to the cookie. The credentials go through the same providers as HTTP (`WsAuthenticator`). |
| Token expiry | When a native socket's access token expires, the server emits `session.revoked` with reason `token_expired` and disconnects it. The client refreshes through REST and reconnects. |
| Revocation | When a session or token is revoked (logout, revoke, password change or reset, a deletion request, suspension), the server re-checks the user's sockets against their live sessions and account status, emits `session.revoked` to each socket whose sign-in ended, and disconnects it. Other sessions' sockets stay. A password change also gives the caller's web session a new id, so its socket reconnects. |
| Limits | Payloads over 16 KB close the connection (`maxHttpBufferSize`). Each socket may send 20 events per 10 s; more are refused with `RATE_LIMITED`. After 5 refused events (unknown, malformed or over the limit) the socket is disconnected. |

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

That is deliberately the only client event. Typing indicators and presence are not in the brief, so they are left out. Any other event name is rejected with `{ error: { code: "UNKNOWN_EVENT" } }`, a malformed `ping` with `INVALID_PAYLOAD`; both count against the invalid-event limit.

*As built:* client events never reach Nest message handlers. One per-socket middleware answers `ping`, refuses everything else and enforces the limits, so the HTTP guards, pipes, filters and interceptors never run on socket traffic.

## Server → client events

Every payload has the shape `{ "type": "<event>", "occurredAt": "<ISO-8601>", "data": { … } }`. The `data` part is validated against its Zod output schema before it is emitted.

| Event | Rooms | `data` | Triggered by |
|---|---|---|---|
| `message.created` | `user:{id}` of every user participant, including the sender so their other devices stay in sync; `club:{id}:inbox` for a club participant | `{ conversationId, message: MessageResponse }` | `messaging.sendMessage`, `messaging.broadcastToParticipants` |
| `message.removed` | every participant's rooms | `{ conversationId, messageId }` | an admin removed a reported message (Q-38, M13): show a placeholder |
| `conversation.read` | the other participant's rooms | `{ conversationId, reader: { userId } \| { clubId }, lastReadMessageId, readAt }` | `messaging.markConversationRead` (read indicators) |
| `conversation.updated` | the caller's own rooms | `{ conversationId, muted, unreadCount }` | mute or unmute, read, a new message |
| `notification.created` | `user:{id}` | `{ notification: NotificationResponse }` | Any notification producer (BR-NTF-2) |
| `unread.counts` | `user:{id}` (also sent once on connect); for staff, also `club:{id}:inbox` scoped to that club | Your own: `{ notifications, conversations }`. A club inbox: `{ clubId, conversations }` (no `notifications`: those are per person). `conversations` counts conversations with unread messages. | Any change to an unread count |
| `session.revoked` | the affected sockets | `{ reason: "logout" \| "revoked" \| "password_changed" \| "suspended" \| "token_expired" }` | auth and admin actions, token expiry |

Payloads never include phone numbers, emails or media URLs. Media is fetched through `media.get`, which signs the URL when the media is requested.

## Delivery and ordering

- Events are emitted **after the database transaction commits**. A client never receives an event for a write that was rolled back.
  - Messaging events (`message.created`, `conversation.read`, `conversation.updated` and their `unread.counts`) are emitted in-process once the service's transaction has resolved.
  - `notification.created` (and the notification count) comes from a second consumer (`realtime-notifications`) of the push messages every producer already writes to the outbox in its transaction. It arrives when the relay runs (every 2 s, only with `JOBS_ENABLED`), and skips notifications already read, dismissed, or reminding of a session cancelled meanwhile.
- Ordering within one conversation follows `messages(created_at, id)`. Clients deduplicate by `message.id` and `clientMessageId`.
- Muted conversations still receive `message.created`, so the open view stays live. Muting suppresses push notifications only (BR-MSG-7).
- Blocked users receive no events from each other: the block check between two people is re-run when the event is emitted, so a block committed after a send still stops its delivery. Blocks never apply to a club inbox (Q-34).
- A message sent as a club names the club only, never the staff member, in events as in REST.

## Scaling beyond one instance (not enabled)

A single API instance is assumed. Running several instances needs:

1. A Socket.IO adapter for cross-instance emits. One option is `@socket.io/redis-adapter` on a TCP Redis, such as Upstash with a TLS Redis URL; Upstash's REST-only access is **not** compatible. The other is `@socket.io/postgres-adapter` on a **direct**, non-pooled Neon connection, because `LISTEN` and `NOTIFY` don't work through PgBouncer in transaction mode.
2. Sticky sessions at the load balancer if long-polling stays enabled, or a WebSocket-only transport.
3. Revocation fan-out sent through the same adapter.

These are documented infrastructure prerequisites (D-008, D-009). Nothing in v1 requires Redis.

## Tests

Built in M8 as `apps/api/test/realtime.e2e-spec.ts`. They use `socket.io-client` against a real Nest app on a random port and the `hobbi_test` database:

- A handshake is rejected with no credentials, an expired token, a suspended user, or a cookie from a foreign `Origin`. A bearer token connects whatever `Origin` its client sends.
- `message.created` reaches both participants and the club inbox room. It never reaches a third user or a manager of another club.
- A removed manager is evicted from the inbox room immediately.
- Unknown and malformed events are rejected, and the socket is disconnected once the limit is exceeded.
- A revoked session disconnects its sockets.
