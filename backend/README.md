# Tijiarat Backend

Centralized REST + WebSocket backend for the Tijiarat classifieds marketplace (web, Android, iOS).
NestJS 11 · TypeScript · Prisma 6 · PostgreSQL 16 · Redis 7 · Node 22 LTS. Modular monolith.

> Status: **Phases 1–8 complete** (Foundation, Authentication, Marketplace core, Discovery, Communication, Trust & safety, Administration, Production readiness). See the roadmap below.
>
> Docs: [API guide](docs/API.md) · [OpenAPI](docs/openapi.json) · [AWS deployment](docs/DEPLOYMENT.md) · [Security review](docs/SECURITY.md) · [Operations runbook](docs/OPERATIONS.md)

## Quick start (Docker, no local Node needed)

```bash
cp .env.example .env                     # edit secrets for anything beyond local dev
docker compose up -d postgres redis minio
docker compose --profile app build api
T="docker compose --profile app run --rm --user $(id -u):$(id -g) -e HOME=/tmp api"
$T npm install
$T npx prisma migrate deploy             # apply migrations
$T npm test                              # unit tests
docker compose --profile app up api      # API on http://localhost:3000
```

With Node 22 installed locally you can instead run `npm install && npm run start:dev`
(use the host-port URLs in `.env.example`: Postgres 5442, Redis 6389).

- Health: `GET /api/v1/health/live`, `GET /api/v1/health/ready`
- Swagger: http://localhost:3000/api/docs (disable with `SWAGGER_ENABLED=false`)

## Environment variables

See `.env.example` (every variable is documented there and validated at startup with zod;
the app refuses to boot on invalid config, and rejects `CORS_ORIGINS=*` in production).

## Database

```bash
npx prisma migrate dev --name <change>   # create + apply a migration (development)
npx prisma migrate deploy                # apply existing migrations (CI / production)
npm run prisma:seed                      # idempotent: 12 categories (+subcategories, attributes), Pakistan locations, optional super admin
```

Never edit production schemas by hand; always ship a Prisma migration.

## Tests

- Unit: `npm test`
- E2E: uses the separate `tijiarat_test` database and Redis DB 1:
  ```bash
  TEST_DB="postgresql://tijiarat:<password>@postgres:5432/tijiarat_test?schema=public"
  RUN_E2E="docker compose --profile app run --rm --user $(id -u):$(id -g) -e HOME=/tmp -e NODE_ENV=test -e LOG_LEVEL=silent -e DATABASE_URL=$TEST_DB -e REDIS_URL=redis://redis:6379/1 api"
  $RUN_E2E npx prisma migrate deploy && $RUN_E2E npm run test:e2e
  ```

## Authentication (Phase 2)

- `POST /auth/register`, `/auth/login` (email or phone + password), `/auth/send-otp` + `/auth/verify-otp`
  (phone OTP login), `/auth/refresh`, `/auth/logout`, `/auth/logout-all`, `/auth/me`,
  `/auth/sessions` (+ `DELETE /auth/sessions/:id`), `/auth/verify-phone/send|confirm`.
- Access tokens: JWT (HS256, 15 min). Refresh tokens: opaque, hashed (SHA-256) in DB, rotated on every
  use; replaying a rotated token revokes the session. Logout is immediate (sessions are checked per request).
- Phones are normalized to E.164 (`+923XXXXXXXXX`). Passwords: Argon2id.
- OTPs: hashed in Redis, TTL, attempt cap, resend cooldown, hourly cap. In development the **console SMS
  provider prints the OTP** in the API logs; it is refused when `NODE_ENV=production`.
  Production uses `SMS_PROVIDER=sns` (Amazon SNS); another gateway = implement `SmsProvider` (`src/auth/sms/sms.provider.ts`) and add it to the factory in `AuthModule`.
- RBAC: `@Roles(Role.ADMIN)` (hierarchical: USER < MODERATOR < ADMIN < SUPER_ADMIN); every route requires
  auth unless marked `@Public()`.
- First admin: set `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (>=12 chars) and run `npm run prisma:seed`.
- Generate secrets: `openssl rand -base64 48`.

## Marketplace core (Phase 3)

- **Categories** (`/categories`, admin: `/admin/categories`): unlimited nesting, inherited per-category attributes
  (TEXT / NUMBER / SELECT / BOOLEAN). `brand` and `condition` are first-class listing fields, not attributes.
  Listings must use a leaf category. Deleting is soft; categories with children can only be disabled.
- **Locations** (`/locations`): Country > Province > City > Area, seeded for all 7 regions. Listings need a city or area.
  Public coordinates are rounded to ~1 km; owners see exact values.
- **Listings** lifecycle: `DRAFT -> PENDING_REVIEW -> ACTIVE -> SOLD/EXPIRED`, `REJECTED`, `REMOVED`.
  "Pause" = `ARCHIVED`; publishing an ARCHIVED listing resumes it. Review can be switched off with the
  `listing.requireReview` setting. Expiry is swept every 10 minutes (and hidden immediately once past).
- **Images**: `POST /listings/:id/images/presign` -> upload straight to S3/MinIO with the returned form ->
  `POST .../confirm` (server validates real bytes, strips metadata, converts to WebP + thumbnail). Raw uploads live under
  the private `uploads/` prefix; processed images under public `media/`. Add an S3 lifecycle rule expiring `uploads/` after 1 day.
- **Settings**: limits live in `platform_settings` (keys in `src/settings/settings.service.ts`, e.g. `listing.maxImages`,
  `listing.expiryDays`) with code defaults. Admins manage them through `/admin/settings` (Phase 7).
- **Local storage**: `docker compose up -d minio` (S3 API on :9100, console on :9101). The `bitnamilegacy/minio` image is
  dev-only because MinIO no longer publishes images on Docker Hub; production uses real S3 + CloudFront.
- Dependency note: `@nestjs/jwt` is pinned to the last CommonJS release (newer majors are ESM-only). Check a Nest add-on's module format before adding it.

## Discovery (Phase 4)

- **Search**: `GET /search` (and `GET /listings`, same engine). Text (`q`) over title, brand, category, city and description;
  filters `category`/`subcategory` (id or slug, descendants included), `province`, `city`, `area`, `minPrice`, `maxPrice`,
  `condition`, `brand`, `negotiable`, `postedWithinDays`; `sort` = `relevance` (default with `q`) | `recent` (default) |
  `price_asc` | `price_desc` | `popular`; `page`/`limit` (max 50). Featured listings are boosted except in price/popular sorts.
  Only ACTIVE, unexpired, non-deleted listings of ACTIVE/SUSPENDED sellers appear.
- **How it works**: PostgreSQL full-text (`search_vector`, `simple` config + `unaccent`, maintained by a trigger, GIN index) with
  prefix matching on the last word. If nothing matches, every word is fuzzy-matched against titles (pg_trgm) and the response
  carries `meta.fuzzy: true`. The engine sits behind `SearchProvider` (`src/search/search.provider.ts`) so Meilisearch/OpenSearch
  can replace it. Result ids + total are cached for `search.cacheTtlSeconds` (30 s; 0 disables); cards are always loaded fresh.
  The search vector includes category and city *names* as of the listing's last save; renaming a category does not re-index old listings.
- **History**: text searches (page 1) are stored asynchronously (`search_history`, purged after `search.historyRetentionDays`).
  `GET /search/suggestions`, `GET /search/trending`, `GET/DELETE /search/history` (own, authenticated).
- **Favorites**: `POST/DELETE /favorites/:listingId` (idempotent), `GET /favorites`, `GET /favorites/check?ids=a,b`.
  `listings.favoriteCount` changes in the same transaction. Emits `favorite.added|removed` on `DomainEvents` (Phase 5 subscribes).
- **Views**: `GET /listings/:id` counts a view in the background: once per signed-in user / IP per `views.dedupeMinutes` (30),
  not the owner, not bots, only ACTIVE listings. `viewCount` is updated by a once-a-minute flush (so it lags by up to a minute).
- Raw-SQL pieces (tsvector trigger, trigram/partial indexes, `immutable_unaccent`) live in the `discovery` migration.

## Communication (Phase 5)

- **Chat (REST)**: `POST /conversations` (message a seller about a listing; reuses the buyer+listing conversation),
  `GET /conversations` (`role`, `archived`), `GET /conversations/unread-count`, `GET /conversations/:id`,
  `GET|POST /conversations/:id/messages`, `POST /conversations/:id/read`, `POST|DELETE /conversations/:id/archive`.
  Messages are text only (max 2000 chars, HTML stripped). `clientMessageId` makes retries idempotent.
  Message history pages backwards with a keyset cursor (`before` = previous `meta.nextCursor`).
  Limits (settings): `chat.messagesPerMinute` (30), `chat.newConversationsPerDay` (20).
- **Chat (WebSocket)**: Socket.IO, namespace `/ws`: `io(baseUrl + '/ws', { auth: { token: <access token> } })`.
  Client -> server (with ack): `message:send {conversationId, body, clientMessageId?}`, `message:read {conversationId}`,
  `typing {conversationId, isTyping}`. Server -> client: `ready`, `message:new`, `conversation:read`, `typing`,
  `notification:new`, `auth:expired`. Acks are `{ ok: true, data }` or `{ ok: false, error: { code, message, details } }`.
  The token is checked once at connect; afterwards the *session* is re-checked every minute and sockets are dropped at once on
  logout/session revoke. REST and WebSocket go through the same `ChatService`. The Redis adapter lets several API instances share rooms.
- **Notifications**: in-app centre (`GET /notifications`, `/unread-count`, `POST /:id/read`, `/read-all`, `DELETE /:id`),
  `GET|PUT /notifications/preferences` (push/email switches, muted types), push devices (`GET|POST /devices`, `POST /devices/unregister`).
  Triggers: listing approved/rejected/removed/expired, someone favorited your listing, price drop / sold on a listing you saved,
  new chat message (push only, and only while the recipient has no open socket). Which event notifies whom: `src/notifications/notifications.listener.ts`;
  channels per type: `src/notifications/notification-types.ts`.
- **Queues (BullMQ on Redis)**: `notifications` (push + email delivery, 5 attempts, exponential back-off) and `maintenance`
  (repeatable jobs replacing the old `@nestjs/schedule` crons: expire listings, flush view counts, orphan-upload cleanup, purge search history /
  listing views / notifications / dead sessions). Schedules are registered on boot (not in tests); BullMQ runs each job on one instance.
- **Providers** (Phase 8): `SMS_PROVIDER` = `console` | `sns`, `EMAIL_PROVIDER` = `console` | `ses`, `PUSH_PROVIDER` = `console` | `fcm` (Android, iOS via APNs, web). Production refuses `console`.
  Interfaces: `SmsProvider`, `EmailProvider`, `PushProvider`; another vendor is one class plus one `case` in the module factory.
  Email is only sent to **verified** addresses; there is no email-verification flow yet, so email delivery is inert for real users.

## Trust & safety (Phase 6)

- **Blocking**: `POST|DELETE /users/:id/block`, `GET /users/me/blocks`. A block works in both directions: neither user can start or continue a chat
  or review the other, and the error (`USER_BLOCKED`) never reveals who blocked whom.
- **Reports**: `POST /reports` (`targetType` = LISTING | USER | CONVERSATION | REVIEW, `reason`, optional `details`), `GET /reports/mine`.
  Evidence is frozen when the report is filed (listing text, last chat messages, review text). One unresolved report per reporter + target; `reports.maxPerDay` limit.
  Staff (moderator+): `GET /admin/reports` (+ `/stats`, `/:id`), `POST /admin/reports/:id/assign`, `POST /admin/reports/:id/resolve` with an action:
  `NO_ACTION` (dismissed), `REMOVE_LISTING`, `HIDE_REVIEW`, `WARN_USER`, `SUSPEND_USER`, `BAN_USER` (admin). The reporter is notified of the outcome.
- **Moderation actions**: `POST /admin/users/:id/warn|suspend` (moderator), `.../ban|restore` (admin), `GET /admin/users/:id/moderation-history`,
  `GET /admin/moderation/actions`. Nobody can act on themselves or on an equal or higher role. Suspended users can sign in but cannot publish, renew, chat or review;
  bans sign the user out everywhere at once. Timed suspensions end through the `restore-suspensions` maintenance job.
  Internal staff notes: `POST|GET /admin/notes` (on a user, listing or report); never shown to regular users.
- **Reviews**: `POST /reviews` (buyer -> seller of a listing), `GET /reviews/mine`, `PATCH|DELETE /reviews/:id`, `PUT|DELETE /reviews/:id/reply` (seller),
  public `GET /users/:id/reviews` (`verified=true` filter) and `GET /users/:id/rating` (average, counts, distribution; also on the public profile).
  A review is **verified** when the seller named the buyer in `POST /listings/:id/mark-sold { buyerId }`; otherwise the reviewer must have messaged the seller about that listing.
  One review per reviewer + listing. Moderators hide/unhide via `POST /admin/reviews/:id/hide|unhide`; hidden reviews leave the rating.
- **Audit log**: `GET /admin/audit-logs` (admin; filters `actorId`, `action` or `prefix.*`, `targetType`, `targetId`, `from`, `to`). Every privileged action writes a row.

## Administration (Phase 7)

- **Users**: `GET /admin/users` (search name/email/phone; filter role, status, phone verified; sort), `GET /admin/users/:id` (detail + activity statistics),
  `PATCH /admin/users/:id/role` (super admin only, never your own), `POST /admin/users/:id/force-logout` (admin). Warn/suspend/ban/restore are the Phase 6 endpoints above.
- **Settings**: `GET /admin/settings`, `GET|PUT|DELETE /admin/settings/:key` (admin). Every key shows its default, current value and allowed range;
  values are type- and range-checked, changes are audited and apply within ~30 s (immediately on the instance that handled the request).
- **Dashboard & analytics**: `GET /admin/dashboard` (moderator+: users, listings by status, moderation queue, engagement) and, for admins,
  `GET /admin/analytics/timeseries?metric=users|listings|conversations|messages|reports|reviews|views|searches&days=&interval=day|week` (zero-filled),
  `/analytics/top-categories`, `/top-cities`, `/top-searches` (`zeroResults=true` shows unmet demand) and `/staff-activity`.
  All figures are computed live from PostgreSQL (UTC buckets); heavy traffic will want caching or a read replica.

## Conventions

- All routes are under `/api/v1`. Success: `{ success, message, data, meta }`.
  Error: `{ success: false, message, error: { code, details } }`.
- Return `new Paginated(items, meta)` from a controller to fill `meta`.
- Business logic lives in services only; controllers use DTOs validated by the global pipe
  (unknown fields are rejected).
- Logs are structured (Pino) with passwords, OTPs, and tokens redacted.

## Roadmap

1. Foundation ✅ · 2. Authentication ✅ · 3. Marketplace core ✅ · 4. Discovery ✅ · 5. Communication ✅
6. Trust & safety ✅ · 7. Administration ✅ · 8. Production readiness ✅

## Production readiness (Phase 8)

- **Security review**: see [docs/SECURITY.md](docs/SECURITY.md) (controls, findings fixed, accepted risks). Route-level regression tests (`test/security.e2e-spec.ts`)
  fail the build if a route becomes public by accident or a staff route stops denying normal users.
- **Real providers**: Amazon SNS (SMS), Amazon SES (email), Firebase Cloud Messaging via the HTTP v1 API (push, no heavy SDK). They use the default AWS credential chain
  (ECS task role). Unit-tested with mocks; verify one real send per channel in staging before launch.
- **Configuration hardening**: production refuses placeholder secrets, identical JWT/OTP secrets, MinIO dev credentials, non-HTTPS media URL, wildcard CORS, console providers;
  Swagger is off unless enabled. S3 keys are optional (IAM role). `TRUST_PROXY` warning at boot.
- **Performance**: hot paths measured with `scripts/perf-seed.sql` + `scripts/perf-explain.sql` on 200k listings / 600k messages; browse went from 158 ms to 1.7 ms and
  worst-case relevance search from 2.1 s to 168 ms. Numbers and caveats in [docs/OPERATIONS.md](docs/OPERATIONS.md).
- **API docs**: Swagger at `/api/docs`, committed contract in [docs/openapi.json](docs/openapi.json) (`npm run docs:openapi`), client guide in [docs/API.md](docs/API.md).
  A test fails if any operation lacks a summary or tag.
- **Platform**: `X-Request-Id` on every response, gzip, ALB-safe keep-alive timeouts, NUL-byte rejection.
- **CI/CD** (`.github/workflows`): `ci.yml` = build, unit + e2e (Postgres, Redis, MinIO services), schema-drift check, `npm audit` (fail on critical), production image build with
  non-root and boot-guard checks. `deploy.yml` = tag-triggered ECS deploy template (OIDC, one-off migration task, rolling update); **not yet run against a real AWS account**.
- **Deployment**: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). `docker build --target prod -t tijiarat-api .`; run `npx prisma migrate deploy` (the CLI is in the image) as a release step before starting new containers.

### Known gaps after Phase 8

Email verification and password reset, Google/Apple sign-in, phone change flow, a separate worker process, keyset pagination for deep result pages, caching for admin analytics,
Prisma 7/8 upgrade (clears four high npm advisories that live in the migration CLI only), WAF and infrastructure-as-code.
