# Frontend API integration map

Paths are under `/api/v1`. Contract: `backend/docs/openapi.json`; conventions: `backend/docs/API.md`.
Roles are minimums: USER < MODERATOR < ADMIN < SUPER_ADMIN. "Done" means integrated and tested; otherwise the planned phase.

## Endpoints

| Area | Endpoints | Access | Apps | Status |
|---|---|---|---|---|
| Sign-in | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` (server side, via `/api/session/*`) | public / signed in | all (register: web) | Done |
| Current user | `GET /users/me` | USER | all | Done |
| OTP, phone verification | `POST /auth/send-otp`, `/auth/verify-otp`, `/auth/verify-phone/send`, `/auth/verify-phone/confirm` | public / USER | web | Done |
| Sessions, security | `GET/DELETE /auth/sessions`, `POST /auth/logout-all`, `GET /users/me/activity`, `POST /users/me/change-password`, `DELETE /users/me` | USER | web | Done, except `/users/me/activity` (sessions list covers it) |
| Profile | `PATCH /users/me`, avatar presign/confirm/delete, `GET /users/{id}`, `/users/{id}/listings`, `/users/{id}/reviews`, `/users/{id}/rating` | USER / public | web, seller | Done (`/rating` comes with the profile) |
| Catalog | `GET /categories`, `/categories/{slug}`, `/categories/{id}/attributes`, `/locations`, `/locations/search`, `/locations/{id}` | public | web, seller | Done |
| Search | `GET /search`, `/listings`, `/search/suggestions`, `/search/trending`; `GET/DELETE /search/history` | public / USER | web | Done |
| Listing details | `GET /listings/{idOrSlug}` | public | web | Done |
| Selling | `POST /listings`, `GET /listings/mine`, `/mine/summary`, `/mine/views`, `/{id}/preview`, `/{id}/stats`, `PATCH/DELETE`, `publish`, `pause`, `mark-sold`, `renew`, `duplicate`, images presign/confirm/order/cover/delete | USER | seller | Done (web also lists `/listings/mine`) |
| Favorites | `GET /favorites`, `/favorites/check`, `POST/DELETE /favorites/{listingId}` | USER | web, seller | Done |
| Chat | `/conversations*`; Socket.IO `/ws`: `message:send`, `message:read`, `typing` → `ready`, `message:new`, `conversation:read`, `typing`, `notification:new`, `auth:expired`, `error` | USER | web, seller, agent | web and seller: done (`message:read` goes over REST); agent: Phase 4 |
| Notifications | `/notifications*` including `/notifications/preferences` | USER | web, seller | Done. `PATCH /users/me/notification-preferences` is unused: delivery never reads it |
| Reports, reviews, blocks | `POST /reports`, `GET /reports/mine`, `/reviews*`, `/users/{id}/block`, `/users/me/blocks` | USER | web, seller | web: reporting and reading reviews done; writing reviews, blocks in Phase 6 |
| Listing moderation | `GET /admin/listings`, `/{id}`, `approve`, `reject`, `remove` (`feature`: ADMIN) | MODERATOR | agent, admin | Phase 4-5 |
| Reports queue | `GET /admin/reports`, `/stats`, `/{id}`, `assign`, `resolve` (ban: ADMIN) | MODERATOR | agent, admin | Phase 4-5 |
| Users | `GET /admin/users`, `/{id}`, `warn`, `suspend`, `moderation-history` | MODERATOR | agent, admin | Phase 4-5 |
| | `ban`, `restore`, `force-logout` | ADMIN | admin | Phase 5 |
| | `PATCH /admin/users/{id}/role` | SUPER_ADMIN | admin | Phase 5 |
| Moderation tools | `GET /admin/moderation/actions`, `/admin/notes`, `POST /admin/notes`, `/admin/reviews*` | MODERATOR | agent, admin | Phase 4-5 |
| Dashboard | `GET /admin/dashboard` | MODERATOR | agent, admin | Phase 4-5 |
| Admin | `/admin/analytics/*`, `/admin/categories*`, `POST/PATCH /admin/locations`, `/admin/settings*`, `GET /admin/audit-logs` | ADMIN | admin | Phase 5 |
| Push devices | `/devices*` | USER | mobile apps | Not needed on web yet |

## Missing from the backend

Found by reading the controllers and DTOs. Nothing here is faked in the frontend. "Smallest change" is a recommendation.

| Needed by the frontend spec | Today | Smallest change |
|---|---|---|
| Forgot / reset password, email verification | none | two token-by-email flows (needs SES out of sandbox) |
| Google / Apple sign-in | table only | OAuth endpoints |
| OTP login for real users | endpoints exist; SMS provider is in the AWS sandbox | lift the SNS sandbox |
| Image messages | text only | chat attachments |
| Account-level contact preferences | per listing only (`showPhone`, `allowChat`) | no change needed |
| Photo limits for the browser (`upload.maxImageBytes`, `listing.maxImages`) | only learned from a refused upload | public settings endpoint |
| Conversations of one listing (buyer picker for "mark sold") | filtered from the latest 50 selling chats | `listingId` filter on `/conversations` |
| `/users/me/notification-preferences` has no effect on delivery | duplicate of `/notifications/preferences` | remove it, or map it to the real table |
| Escalate report to admin; request listing changes; support tickets | none | `escalate` action; the others can wait (use notes, reject with reason) |
| Report reasons "misleading price", "duplicate" | enum: SPAM, SCAM, PROHIBITED_ITEM, INAPPROPRIATE, HARASSMENT, FAKE_LISTING, WRONG_CATEGORY, OTHER | use OTHER / SPAM, or extend the enum |
| Admin listing filters by category and city | status, text, seller only | add filters |
| Custom date range in analytics | `days` (1-365) only | add `from` / `to` |
| Create staff accounts, per-user permissions | promote an existing user by role | keep roles; no change needed |
| Re-enable disabled locations, manage countries | no admin list of inactive locations; a parent is required | `GET /admin/locations` |
| Category icon upload | `icon` is a text name | choose from an icon set (no change) |
| Maintenance mode, feature flags, OTP and notification settings | not platform settings | add settings keys when the behaviour exists |

## Added for the seller dashboard (Phase 3)

- `GET /listings/mine` items also carry `category`, `views`, `favorites`, `rejectionReason`.
- `GET /listings/mine/summary`: totals, counts by status, five most viewed and most saved.
- `GET /listings/mine/views?days=1-90&listingId=`: views per day in Pakistan time, zero-filled. View rows are kept 90 days.
- `viewCount` totals lag the daily series by up to a minute (they are flushed in batches).

## Added for the marketplace (Phase 2)

- `listingCount` on every node of `GET /categories`.
- `featured=true|false` on `GET /search` and `GET /listings`.
- `/auth/refresh` has its own limit (60/min per IP) instead of the strict 10/min.

## Limits to handle

- `/auth/*` other than refresh allows 10 requests/min per IP per route. Mobile networks in Pakistan share IPs between
  many users, so `login` can still be throttled for innocent people at peak times.
- Other routes allow 100/min per IP. The web server caches public data for 60 s; listing pages, profiles and search
  forward the visitor's `X-Forwarded-For`. With the API's `TRUST_PROXY=1` and web calling it directly, that address is
  what gets limited. Confirmed on the live server 2026-12-03 (locally `TRUST_PROXY` is 0).
- A listing page reads the listing on the server, so a view is attributed to the forwarded visitor address.
- The sitemap lists categories and the newest 1,000 listings.
