# API Standards

Status: **Phase 1 draft, awaiting approval** (2026-12-23). Every endpoint in [FEATURE_ENDPOINT_MATRIX.md](FEATURE_ENDPOINT_MATRIX.md) follows these standards.

## 1. Base URL and versioning

| Environment | Base URL |
|---|---|
| Local | `http://localhost:3002/v1` |
| Hosted (example) | `https://api.example.com/v1` |

- Clients take the base URL from their own public configuration, never a secret: `NEXT_PUBLIC_API_URL` for web and `EXPO_PUBLIC_API_URL` for mobile.
- URI versioning sets `v1` as the default version.
- These routes are version-neutral:
  - `GET /health/live`
  - `GET /health/ready`
  - `GET /docs` (Swagger UI)
  - `GET /docs/openapi.json`
- A breaking change means `/v2` for the affected routes. Additive changes, such as new optional fields or new endpoints, stay in `v1`. Clients must ignore fields they don't recognize.

## 2. Resource naming

- Path segments are lowercase and kebab-case, with plural nouns: `/v1/membership-requests/{requestId}`.
- Path parameters are named `{xxxId}` and always contain UUIDs. Slugs appear only in query parameters.
- Nesting is used **only to create or list within a parent**, such as `POST /clubs/{clubId}/activities`. Every other operation on an item uses the flat path, `/activities/{activityId}`, and the server resolves the owning club from the resource itself.
- The signed-in user's own collections live under `/me/...`.
- State transitions that are not plain field updates are named action sub-resources using `POST`: `/bookings/{id}/approve`, `/activities/{id}/publish`. This keeps each transition's permissions, audit and business rules explicit.
- JSON fields are `camelCase`. Database columns stay `snake_case`, and the mapping between them is done in repositories.

## 3. HTTP methods and status codes

| Method | Use | Success |
|---|---|---|
| `GET` | Read. Safe, cacheable only where documented. | `200` |
| `POST` | Create, or perform an action. | `201` with a `Location` header (create), `200` (action that returns the resource), `202` (queued, such as a campaign send) |
| `PATCH` | Partial update. Omitted fields are unchanged; `null` clears nullable fields. | `200` with the resource |
| `PUT` | Idempotent create-or-replace: follow, like, block, mute, interests, reply, attendance. | `200`, or `204` when there is no body |
| `DELETE` | Remove, or the reverse of a `PUT` relation. Idempotent. | `204` |

| Error status | Meaning |
|---|---|
| `400` | Validation failed (schema). `code = VALIDATION_FAILED`, with `errors[]`. |
| `401` | Not authenticated, or the session or token is expired or revoked. |
| `403` | Authenticated and the resource is visible, but the action is not permitted. Also returned on a CSRF failure. |
| `404` | The resource does not exist **or is not visible to the caller**. This also covers blocked users and other clubs' drafts, so resources cannot be enumerated. |
| `409` | A state conflict: duplicate, wrong current state, full capacity, or an idempotency key already in use. |
| `413` | The body is too large. JSON is limited to 100 KB, and there are no file uploads through the API. |
| `415` | Unsupported content type. |
| `422` | Valid shape, but a business rule rejected it: age, verification, subscription or timing. |
| `429` | Rate limited, with a `Retry-After` header. |
| `500` | Unexpected error. The response is generic and gives no internal detail. |
| `503` | Not ready, or a dependency is unavailable. |

## 4. Errors: RFC 9457 problem details

`Content-Type: application/problem+json`:

```json
{
  "type": "/problems/session-full",
  "title": "Session is full",
  "status": 409,
  "code": "SESSION_FULL",
  "detail": "This session has no free seats. You can join the waitlist.",
  "requestId": "01JH…",
  "errors": [{ "path": "body.startsAt", "message": "Must be in the future" }]
}
```

- `type` is a relative URI reference (`/problems/<code-in-kebab-case>`), which RFC 9457 allows; it does not need to resolve.
- `code` is a stable `SCREAMING_SNAKE_CASE` value, and clients branch on it. All codes are listed in `@hobbi/validation` as an enum and in OpenAPI.
- Error responses never include stack traces, SQL, internal IDs belonging to other tenants, or personal data.

## 5. Request and response schemas

- Every body, query and path parameter, and every response, has a Zod schema in `@hobbi/validation` (D-001).
- Each schema is registered under a stable OpenAPI component name, such as `BookingResponse` or `CreateBookingRequest`.
- Unknown request fields are **rejected** (`strict`), so typos show up instead of being ignored.
- Responses are parsed through their output schema before they are sent, which removes any column that is not part of the contract.
- Single resources are returned as the object itself, with no envelope.

## 6. Pagination

Cursor-based pagination on every list:

```
GET /v1/me/bookings?limit=20&cursor=eyJ…
→ 200 { "data": [ … ], "page": { "nextCursor": "eyJ…" | null, "hasMore": true } }
```

- `limit` defaults to 20, with a maximum of 100.
- `cursor` is opaque: base64url-encoded JSON of the sort key and `id`, signed with HMAC so it cannot be tampered with. A cursor is valid only with the same filters and sort.
- Exception: `auth.listSessions` returns `{ data }` without paging, because the list is bounded per account.
- No total counts by default. Where a count is cheap and useful, such as unread counts or admin queues, it is a separate field or endpoint.

## 7. Filtering, sorting and search

- Filters are explicit and typed query parameters: `status`, `categoryId`, `from`, `to`, `clubId`. There is no generic filter language.
- Arrays repeat the key: `status=pending&status=approved`.
- `sort` takes a single allowlisted field per endpoint, with a `-` prefix for descending, for example `sort=-startsAt`. Each endpoint documents its allowed values and default.
- Search uses `q`: 2 to 100 characters, PostgreSQL full-text search plus prefix matching (D-015).
- Geo uses `lat`, `lng` and `radiusKm`, with a radius of 1 to 100 km and a default of 25.
- Range parameters are `from` and `to` in ISO 8601. `from` is inclusive and `to` is exclusive.

## 8. Dates, times and money

- Timestamps are ISO 8601 in UTC with a `Z` suffix, such as `2027-03-01T17:00:00Z`.
- Sessions also return `timezone` (an IANA zone) so clients can show local venue time.
- Date-only values, such as `dateOfBirth`, use `YYYY-MM-DD`.
- Durations are given in minutes, as integers.
- Money is `{ "amountMinor": 1500, "currency": "EUR" }`. Free activities have `amountMinor: 0`. There are no payment endpoints, by design.

## 9. Authentication

| Client | Mechanism | Details |
|---|---|---|
| Web (Next.js) | Session cookie `__Host-sid` | HttpOnly, Secure, SameSite=Lax, Path=/. The browser sends it with `credentials: 'include'`, and the server stores only its hash (D-002). |
| Native (Expo) | `Authorization: Bearer <access JWT>` | The access token lasts about 15 minutes. The refresh token is rotated on every use through `POST /v1/auth/token/refresh`, and reusing an old one revokes the whole token family. Both tokens are kept in `expo-secure-store`. |

- The login body has `client: "web" | "native"`. A `web` login sets the cookie and returns no tokens. A `native` login returns tokens and sets no cookie.
- **Optional authentication** (for example `media.get`): a caller may omit credentials, but credentials that are sent and invalid get 401. They are never silently treated as anonymous.
- Swagger declares both `cookieAuth` (`@ApiCookieAuth('session')`) and `bearerAuth` (`@ApiBearerAuth('bearer')`) on every authenticated operation.
- **CSRF:**
  - Cookie-authenticated unsafe methods (`POST`, `PUT`, `PATCH`, `DELETE`) are checked with Nest 12's built-in CSRF protection (`enableCsrfProtection`, which validates `Origin` and `Sec-Fetch-Site` against the allowlist), plus SameSite=Lax.
  - Bearer requests are exempt, because they carry no ambient credentials.
  - Confirmed in F0: a cookie request with `Sec-Fetch-Site: cross-site`, or an `Origin` not in the allowlist, is refused with `403 CSRF_REJECTED`. Sign-in itself is protected the same way (login CSRF).
- **CORS:**
  - `CORS_ORIGINS` is an explicit allowlist, such as `http://localhost:3000` and `https://app.example.com`.
  - `credentials: true` is sent only for those origins. There is never a wildcard.
  - Native requests send no `Origin`, so CORS does not apply to them.
- **Cookie scope:** `__Host-` cookies are bound to the API host. In hosted environments, `app.example.com` and `api.example.com` are the same site, so SameSite=Lax cookies are sent with credentialed `fetch` calls. As an alternative, Next.js could rewrite `/api/*` to the API to make calls same-origin. That is a web configuration change and is **not** planned in this phase.

## 10. Authorization

- Deny by default: the global guard rejects any route without an explicit policy or a `@Public()` marker.
- Each route declares its policy, such as `@Can(BookingPolicy, 'approve', ...)`. Resource-level checks run in the service after the resource is loaded, using the club that owns it (D-003).
- Swagger documentation for each operation includes the roles, the permission, and the ownership rule (see [RBAC_MATRIX.md](RBAC_MATRIX.md)).

## 11. Idempotency and concurrency

- `PUT` and `DELETE` are idempotent by definition.
- These creating `POST` endpoints accept an optional `Idempotency-Key` header (1 to 255 printable ASCII characters; a UUID is recommended):
  - `bookings.create` (kept for 24 hours; since M5)
  - `campaigns.send` (kept for 24 hours; since M11)
  - `media.initiateUpload` (kept for 5 minutes only, because a replay returns the same presigned upload URL, which lives about 10 minutes; since M5)
  - `messaging.sendMessage`, which uses `clientMessageId` in the body instead
  - `messaging.broadcastToParticipants` (kept for 24 hours; since M8)
- Behaviour of `Idempotency-Key`:
  - Replaying a request with the same key and body returns the original response, with `Idempotent-Replayed: true`.
  - Reusing a key with a different body returns `422 IDEMPOTENCY_KEY_REUSED`.
  - A key that is still being processed returns `409 IDEMPOTENCY_KEY_IN_USE`, with `Retry-After`.
  - A malformed key returns `400 IDEMPOTENCY_KEY_INVALID`.
  - Keys are scoped to the signed-in user: two users with the same key never see each other's results.
  - Client errors (4xx) are final and replayed as they were; server errors (5xx) are not stored, so a retry runs again.
  - Records live in PostgreSQL (`idempotency_keys`, D-010), so replays work across instances and restarts.
- Natural uniqueness is the first line of defence (D-010).
- Transactions are owned by services. Concurrency-sensitive writes use atomic conditional updates (DATABASE_DESIGN §8).

## 12. Rate limiting

Limits are set with `@nestjs/throttler` and keyed by user ID, falling back to IP when the caller is anonymous.

| Scope | Default (tunable through env) |
|---|---|
| Global | 120 requests per minute |
| `auth.login`, `auth.register` | 10 requests per minute per IP and per email |
| `auth.requestPasswordReset` | 5 per hour per IP and per email |
| `messaging.sendMessage` | 60 per minute per account (since M8) |
| `messaging.broadcastToParticipants` | 30 per hour per account (since M8) |
| `attendance.sendAnnouncement` | 30 per hour per account |
| `safety.createReport` | 20 per hour |
| `media.initiateUpload` | 30 per hour |

As implemented, `default` is keyed by the signed-in user, or the IP when anonymous; the throttler runs after authentication. The credential and password-reset limits are separate named throttlers, each counted twice, once per IP and once per email. Every 429 carries a standard `Retry-After` header. The store is in-memory, which is enough for a single instance. Running multiple instances needs a Redis store, which is documented and not enabled.

## 13. Swagger documentation requirements

Every operation must have each of the following, and a test fails the build when an operation is missing one:

- `@ApiTags`, using one of the 22 tags.
- `@ApiOperation` with a stable `operationId` (`<tag-prefix>.<verb><Noun>`), a `summary`, and a `description` that states the purpose, authorized roles and permissions, ownership rules and business rules.
- `@ApiParam` and `@ApiQuery` for each parameter, generated from Zod where possible.
- `@ApiBody` and `@ApiResponse` with a schema and an example, for the success response and for every error status the operation can return.
- `@ApiBearerAuth` and `@ApiCookieAuth` on authenticated routes.

The test walks the generated document and checks all of these.

## 14. Logging and privacy

- Every request gets a `requestId` (from `X-Request-Id`, or generated), which is returned in the response header and in error bodies.
- Logs never contain:
  - request or response bodies for auth, profile or media endpoints
  - passwords, tokens, cookies, phone numbers or emails
  - verification document keys or presigned URLs
- A redaction list is tested.
