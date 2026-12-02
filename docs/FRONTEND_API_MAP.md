# Frontend API integration map

Paths are under `/api/v1`. Contract: `backend/docs/openapi.json`; conventions: `backend/docs/API.md`.
Roles are minimums: USER < MODERATOR < ADMIN < SUPER_ADMIN. "Done" means integrated and tested; otherwise the planned phase.

## Endpoints

| Area | Endpoints | Access | Apps | Status |
|---|---|---|---|---|
| Sign-in | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` (server side, via `/api/session/*`) | public / signed in | all (register: web) | Done |
| Current user | `GET /users/me` | USER | all | Done |
| OTP, phone verification | `POST /auth/send-otp`, `/auth/verify-otp`, `/auth/verify-phone/send`, `/auth/verify-phone/confirm` | public / USER | web | Phase 2 |
| Sessions, security | `GET/DELETE /auth/sessions`, `POST /auth/logout-all`, `GET /users/me/activity`, `POST /users/me/change-password`, `DELETE /users/me` | USER | web | Phase 2 |
| Profile | `PATCH /users/me`, avatar presign/confirm/delete, `GET /users/{id}`, `/users/{id}/listings`, `/users/{id}/reviews`, `/users/{id}/rating` | USER / public | web, seller | Phase 2-3 |
| Catalog | `GET /categories`, `/categories/{slug}`, `/categories/{id}/attributes`, `/locations`, `/locations/search`, `/locations/{id}` | public | web, seller | Phase 2 |
| Search | `GET /search`, `/listings`, `/search/suggestions`, `/search/trending`; `GET/DELETE /search/history` | public / USER | web | Phase 2 |
| Listing details | `GET /listings/{idOrSlug}` | public | web | Phase 2 |
| Selling | `POST /listings`, `GET /listings/mine`, `/{id}/preview`, `/{id}/stats`, `PATCH/DELETE`, `publish`, `pause`, `mark-sold`, `renew`, `duplicate`, images presign/confirm/order/cover/delete | USER | seller | Phase 3 |
| Favorites | `GET /favorites`, `/favorites/check`, `POST/DELETE /favorites/{listingId}` | USER | web, seller | Phase 2 / 6 |
| Chat | `/conversations*`; Socket.IO `/ws`: `message:send`, `message:read`, `typing` → `ready`, `message:new`, `conversation:read`, `typing`, `notification:new`, `auth:expired`, `error` | USER | web, seller, agent | Phase 3 / 6 |
| Notifications | `/notifications*`, `PATCH /users/me/notification-preferences` | USER | web, seller | Phase 3 / 6 |
| Reports, reviews, blocks | `POST /reports`, `GET /reports/mine`, `/reviews*`, `/users/{id}/block`, `/users/me/blocks` | USER | web, seller | Phase 2 / 6 |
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
| Seller "My listings" views, favorites, category columns | listing cards have none of these | add `stats` and `category` to `/listings/mine` |
| Seller totals for views / favorites | per listing only | `GET /listings/mine/summary` |
| Views over time, performance timeline | totals only (`/listings/{id}/stats`) | per-day views endpoint (`listing_views` already stores rows) |
| Category listing counts | none | add `listingCount` to `GET /categories` |
| "Featured listings" section | featured sort first; no filter | `featured=true` on search |
| Image messages | text only | chat attachments |
| Escalate report to admin; request listing changes; support tickets | none | `escalate` action; the others can wait (use notes, reject with reason) |
| Report reasons "misleading price", "duplicate" | enum: SPAM, SCAM, PROHIBITED_ITEM, INAPPROPRIATE, HARASSMENT, FAKE_LISTING, WRONG_CATEGORY, OTHER | use OTHER / SPAM, or extend the enum |
| Admin listing filters by category and city | status, text, seller only | add filters |
| Custom date range in analytics | `days` (1-365) only | add `from` / `to` |
| Create staff accounts, per-user permissions | promote an existing user by role | keep roles; no change needed |
| Re-enable disabled locations, manage countries | no admin list of inactive locations; a parent is required | `GET /admin/locations` |
| Category icon upload | `icon` is a text name | choose from an icon set (no change) |
| Maintenance mode, feature flags, OTP and notification settings | not platform settings | add settings keys when the behaviour exists |

## Limits to handle

- `/auth/*` allows 10 requests/min per IP per route. Mobile networks in Pakistan share IPs between many users, so
  `login` and `refresh` can be throttled for innocent people. Recommended: a higher limit for `/auth/refresh`.
- Other routes allow 100/min per IP. Server-rendered pages (Phase 2) all come from the web server's address, so they
  must cache public data or forward the visitor's IP.
