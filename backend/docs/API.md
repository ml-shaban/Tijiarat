# Tijiarat API: client integration guide

The machine-readable contract is [`openapi.json`](./openapi.json) (regenerate with `npm run docs:openapi`; live Swagger UI at `/api/docs`
when `SWAGGER_ENABLED=true`). This page covers the conventions every client (web, Android, iOS) must know.

## Conventions

- Base URL `/api/v1`. JSON only. Unknown body fields are rejected with `400 VALIDATION_ERROR`.
- Success: `{ "success": true, "message": "...", "data": ..., "meta": {} }`.
- Error: `{ "success": false, "message": "...", "error": { "code": "...", "details": [...] } }`. **Branch on `error.code`**, not on `message`.
  Validation errors: `details: [{ "field": "email", "messages": ["..."] }]`.
- Lists: `?page=1&limit=20` (limit <= 50); `meta` = `{ page, limit, total, totalPages }`. Chat history is cursor-based (`meta.nextCursor`, pass as `before`).
- Every response has `X-Request-Id`. Send your own `X-Request-Id` (8-64 chars of `A-Za-z0-9._-`) to correlate client and server logs; quote it in bug reports.
- Responses over 1 KB are gzip-compressed when you send `Accept-Encoding: gzip` (browsers and OkHttp/URLSession do this automatically).
- Text you send is sanitized (HTML stripped). NUL characters anywhere in a request are rejected with `400 BAD_REQUEST`.

## Authentication

1. `POST /auth/register` or `/auth/login` (email or phone + password), or `/auth/send-otp` + `/auth/verify-otp` (phone OTP). Response: `{ user, tokens: { accessToken, refreshToken, ... } }`.
2. Send `Authorization: Bearer <accessToken>` (valid 15 min). Public endpoints work without it; some (listing details, search) personalise when it is present.
3. On `401 TOKEN_INVALID` call `POST /auth/refresh { refreshToken }` **once, serialized across tabs/requests**. Refresh tokens rotate on every use; replaying an
   old one (for example two parallel refreshes) revokes the session and the user must sign in again. Store the new pair atomically.
4. `403 ACCOUNT_BLOCKED` = banned/deactivated (sign out). `403 ACCOUNT_RESTRICTED` = suspended (can browse; cannot publish, renew, chat or review).
5. Rate limits per IP and route: `/auth/*` 10/min, except `/auth/refresh` 60/min (`REFRESH_THROTTLE_LIMIT`); other routes 100/min.
6. Sign out: `POST /auth/logout` (this device) or `/auth/logout-all`. Staff can also end sessions remotely; the socket is dropped immediately.

## Error codes

| Code | HTTP | Meaning / what to do |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Fix the fields in `details` |
| `BAD_REQUEST` | 400 | Request is not acceptable as sent |
| `UNAUTHORIZED` / `TOKEN_INVALID` | 401 | Refresh the token (see above) or sign in |
| `INVALID_CREDENTIALS` | 401 | Wrong email/phone or password |
| `ACCOUNT_LOCKED` | 429 | Too many failed logins; `details[0].retryAfterSeconds` says how long to wait |
| `FORBIDDEN` | 403 | Not allowed (role or ownership) |
| `ACCOUNT_BLOCKED` / `ACCOUNT_RESTRICTED` | 403 | Banned / suspended (see above) |
| `USER_BLOCKED` | 403 | A block exists between the two users (deliberately does not say who blocked whom) |
| `PHONE_NOT_VERIFIED` | 403 | Verify the phone first (when the platform requires it to publish) |
| `NOT_FOUND` | 404 | Missing, or not visible to you |
| `CONFLICT` / `ACCOUNT_EXISTS` / `DUPLICATE_LISTING` | 409 | Already exists (duplicate review/report/listing/account) |
| `INVALID_STATE` | 409 | The resource is in a state that does not allow this action |
| `LISTING_LIMIT` | 409/429 | Active-listing or photo cap reached (409), or the daily new-listing cap (429) |
| `PAYLOAD_TOO_LARGE` | 413 | Body or upload too big |
| `RATE_LIMITED` / `OTP_RATE_LIMITED` | 429 | Slow down; retry later |
| `OTP_INVALID` | 400/401 | Wrong or expired code |
| `SERVICE_UNAVAILABLE` | 503 | Dependency down; retry with back-off |
| `INTERNAL_ERROR` | 500 | Bug; report with the `X-Request-Id` |

## Catalog and search

- `GET /categories` returns the tree with `listingCount` on every node: live listings, subcategories included, cached for up to a minute.
- `GET /search` and `GET /listings` accept `featured=true` (only currently featured listings) or `featured=false` (the others).

## Image uploads (listings and avatars)

1. `POST /listings/:id/images/presign { contentType, sizeBytes }` returns `{ imageId, upload: { url, fields }, expiresInSeconds, maxBytes, method: "POST" }`.
2. `POST` the file to `upload.url` as multipart form data: **all `upload.fields` first, the `file` part last**. S3 enforces size and content type.
3. `POST /listings/:id/images/:imageId/confirm`: the server validates the real bytes, strips metadata, converts to WebP (+ thumbnail). Only then does the image appear.
Avatars use the same flow: `/users/me/avatar/presign` returns `{ uploadId, upload }`; then `/users/me/avatar/confirm { uploadId }`.

## Realtime (Socket.IO)

Connect to namespace `/ws`: `io(BASE_URL + '/ws', { auth: { token: accessToken }, transports: ['websocket'] })`.

- Use `transports: ['websocket']` in production: the default long-polling fallback needs sticky sessions on the load balancer when more than one API instance runs.
- Client to server (all with an ack `{ ok: true, data }` or `{ ok: false, error: { code, message, details } }`):
  `message:send { conversationId, body, clientMessageId? }`, `message:read { conversationId }`, `typing { conversationId, isTyping }`.
- Server to client: `ready`, `message:new`, `conversation:read`, `typing`, `notification:new`, `auth:expired`, `error`.
- The token is checked at connect time; the *session* is re-checked every minute. On `auth:expired` or a disconnect with an auth error: refresh the token, reconnect.
- Always send a `clientMessageId` (UUID). Retrying the same id never creates a duplicate, so it is safe to resend after a dropped connection.
- After reconnecting, fetch missed messages with `GET /conversations/:id/messages` and `GET /conversations/unread-count`; the socket does not replay history.

## Push notifications

Register the FCM token with `POST /devices { token, platform: ANDROID|IOS|WEB, deviceName?, appVersion? }` after sign-in and whenever FCM rotates it;
`POST /devices/unregister { token }` on sign-out. Payload `data` always includes `type` (e.g. `NEW_MESSAGE`, `LISTING_APPROVED`) plus ids such as `listingId` /
`conversationId` for deep links. Chat pushes are only sent while the user has no open socket.

## Idempotency and safe retries

| Action | Retry behaviour |
|---|---|
| Send message | Safe with the same `clientMessageId` |
| Favorite / unfavorite, block / unblock | Idempotent |
| Create report / review | Second attempt returns `409 CONFLICT` (treat as success) |
| Create listing | Same content within the duplicate window returns `409 DUPLICATE_LISTING` |
| Refresh token | **Not** retryable with the old token after success |
