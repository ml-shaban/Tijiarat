# Tijiarat Backend: Handoff (end of Phase 8; all 8 phases done)

Updated 2026-12-01. Phases 1-8 are done. What remains is launch work (see "After Phase 8").
Phase 4 and 5 summaries are in the "State at end of Phase N" sections below.

## Repository layout (changed 2026-12-02, frontend Phase 1)
The backend moved to `backend/`; all backend paths and commands below are relative to it. Frontend apps: `web/`, `seller/`,
`agent/`, `admin/`, with common code in `shared/` (npm workspaces at the root). See the root `README.md`.
Frontend Phase 1 (foundation) is done: API client, cookie-based sessions, route protection, dashboard shells, sign-in/register.
Frontend Phase 2 (marketplace in `web/`) is done: home, categories, search with URL filters, listing and seller pages,
location picker, password and SMS-code sign-in, account area, sitemap/robots. Backend additions: category `listingCount`,
`featured` search filter, `REFRESH_THROTTLE_LIMIT` (60/min).
**2026-12-03: API redeployed and all four web apps are live** (see `deploy/aws-single-server/README.md`). No conversation or notification inbox on web yet (a buyer can send a
first message but not read replies until then; fixed in Phase 3, not yet deployed).
**Frontend Phase 3 (seller dashboard) is done, committed on branch `frontend-phase-3` (not pushed or deployed)** (2026-12-03): overview, listings table,
listing wizard, per-listing and overall analytics, inbox (Socket.IO), favorites, notifications, profile; web gained
`/account/messages` and `/account/notifications`. Shared chat/notification/profile/location components live in `shared/`.
Backend additions: `/listings/mine/summary`, `/listings/mine/views`, extra fields on `/listings/mine` (no migration).
**Deploy the API before the seller and web apps**, which depend on them. Next: Phase 4 (agent dashboard).
Backend gaps: `docs/FRONTEND_API_MAP.md`.
Frontend commands: `docker compose run --rm --no-deps web sh -c "npm run typecheck && npm run lint && npm test && npm run build"`.

## What this project is
Centralized REST + WebSocket backend for the Tijiarat classifieds marketplace (web, Android, iOS).
NestJS 11 / TypeScript / Prisma 6 / PostgreSQL 16 / Redis 7 / Node 22 (modular monolith).
The original master spec (8 phases) was given by the user; the phase list is at the bottom.

## Environment quirks (important)
- **Host Node is v18, so everything runs in Docker (node:22).** Use this helper for any npm/prisma/jest command:
  ```bash
  cd /home/rizwan/Desktop/shaban-work/tijiarat/backend
  R="docker compose --profile app run --rm --user $(id -u):$(id -g) -e HOME=/tmp api"
  $R npm run build          # check `echo $?`, don't grep for "error" (colored output hides it)
  $R npm test               # unit tests
  $R npx prisma migrate dev --name <name>      # (use --create-only to hand-edit SQL, e.g. GIN/tsvector indexes)
  $R npm run prisma:seed
  ```
- **e2e tests** need Postgres, Redis and MinIO running (`docker compose up -d postgres redis minio`) and the separate
  `tijiarat_test` DB + Redis DB 1 + bucket `tijiarat-test`:
  ```bash
  T="postgresql://tijiarat:change-me-local-only@postgres:5432/tijiarat_test?schema=public"
  E="docker compose --profile app run --rm --user $(id -u):$(id -g) -e HOME=/tmp -e NODE_ENV=test -e LOG_LEVEL=silent -e AUTH_THROTTLE_LIMIT=1000 -e THROTTLE_LIMIT=100000 -e DATABASE_URL=$T -e REDIS_URL=redis://redis:6379/1 -e S3_ENDPOINT=http://minio:9000 -e S3_PRESIGN_ENDPOINT=http://minio:9000 -e S3_BUCKET=tijiarat-test -e S3_PUBLIC_BASE_URL=http://minio:9000/tijiarat-test -e S3_AUTO_CREATE_BUCKET=true api"
  $E npx prisma migrate deploy      # after adding any migration
  $E npm run test:e2e
  ```
- Host ports (chosen to avoid the user's existing Postgres on 5433): Postgres **5442**, Redis **6389**, MinIO **9100** (S3) / **9101** (console), API **3000**.
- `docker compose --profile app up -d api` runs the dev server (watch mode); `docker compose --profile app stop api` to stop.
- `minio/minio` is no longer on Docker Hub, so compose uses `bitnamilegacy/minio` (dev only).
- **ESM trap:** newest `@nestjs/jwt` (12) is ESM-only and breaks Jest/CommonJS. Pinned: `@nestjs/jwt@11.0.2`.
  Check module format before adding Nest add-ons. Phase 5 packages (`@nestjs/bullmq`, `bullmq`, `@nestjs/websockets`,
  `@nestjs/platform-socket.io`, `socket.io`, `@socket.io/redis-adapter`, `socket.io-client`) were checked: all CommonJS.
  `@nestjs/schedule` was removed in Phase 5 (BullMQ repeatable jobs replace it).
- **Prisma migrations + hand-written SQL:** `prisma migrate dev --create-only` will DROP anything it cannot model (this deleted the
  tsvector column once). Raw objects that Prisma can express are now declared in `schema.prisma` (`searchVector Unsupported("tsvector")`,
  GIN indexes). ALWAYS read the generated SQL for `DROP` before applying. Expression/partial indexes are ignored by Prisma (safe).
  `migrate dev` also hangs in this non-interactive shell; use `--create-only` then `migrate deploy`. `migrate reset` is blocked by the permission classifier (it wipes the dev DB).
- `.env` is git-ignored and holds local-only secrets (generated). `.env.example` documents every variable.
- Never run the dev API container as root (compose now sets `user:`) or `dist/` becomes root-owned.
- The project is a git repository (single commit so far; Phase 4 changes are uncommitted).

## User preferences / decisions so far
- No ESLint/Prettier (user said skip).
- SMS: console provider only (prints OTP in development; refused in production). No gateway vendor chosen.
- Work phase by phase; at the end of each phase report: files, features, DB changes, endpoints, tests, limitations, next steps.
- Don't claim a feature is complete unless implemented and tested.

## State at end of Phase 3
- Build passes; **65 unit tests**, **88 e2e tests** green (5 suites: health, auth, catalog, users, listings). Repeatable.
- Dev DB is seeded (12 root categories / 66 total, 17 attributes, 7 provinces / 46 cities / 68 areas).
  `npm run prisma:seed` is idempotent; optional super admin via `SEED_ADMIN_EMAIL` + `SEED_ADMIN_PASSWORD` (>=12 chars).
- Swagger at `/api/docs` (60 documented paths).

### Architecture facts to remember
- Global guards in order: Throttler (Redis storage) -> `JwtAuthGuard` (everything private unless `@Public()` / `@OptionalAuth()`)
  -> `RolesGuard` (`@Roles(Role.X)` is a *minimum* role; hierarchy USER < MODERATOR < ADMIN < SUPER_ADMIN).
- Access token = JWT (15 min) with `sub` + `sid`; the guard re-checks the session and user status in the DB on every request
  (role/status never come from the token). Refresh tokens are opaque `<sessionId>.<secret>`, SHA-256 hashed, rotated each use;
  replaying the previous token revokes the session.
- Response envelope `{success,message,data,meta}`; errors `{success:false,message,error:{code,details}}`.
  Return `new Paginated(items, pageMeta(...))` from a controller for lists. `PaginationDto` (page/limit<=50, `.skip`).
- Error codes live in `src/common/constants/error-codes.ts`.
- Text sanitizers (`sanitizeLine`, `sanitizeBlock`) in `src/common/utils/transforms.ts`; apply to any user-written text.
- `CacheService` (`src/redis/cache.service.ts`) is for PUBLIC data only (categories, locations).
- `SettingsService` (`src/settings/`): defaults in code, overridden by rows in `platform_settings` (30 s in-memory cache).
  Keys: `listing.maxActivePerUser`(50) `listing.maxPerDay`(20) `listing.expiryDays`(30) `listing.maxImages`(10)
  `listing.minImages`(1) `listing.requireReview`(true) `listing.requireVerifiedPhone`(false) `upload.maxImageBytes`(5 MB).
  Tests set them via `platform_settings` + `SettingsService.invalidate()`.
- Storage: `StorageProvider` interface (`src/uploads/storage.provider.ts`), S3 implementation. Raw uploads in private `uploads/`,
  processed WebP in public `media/`. Images: presign (POST policy with size + content-type) -> direct upload -> `confirm`
  (sharp validates, strips metadata, WebP + thumb). Processing is synchronous for now.
- Listing statuses: DRAFT, PENDING_REVIEW, ACTIVE, REJECTED, SOLD, EXPIRED, ARCHIVED (= "paused"), REMOVED.
  Rules table + state machine in `src/listings/listing-lifecycle.ts`. Public listing visibility logic is in
  `ListingsService.getOne`. Listing card/full mappers in `src/listings/listing.mapper.ts`.
- `Listing.cityId` is a deliberate denormalization (fast city filtering); `Listing.locationId` is the city or area.
  `Listing.favoriteCount` / `viewCount` columns exist but nothing updates them yet.
- Periodic jobs: BullMQ `maintenance` queue (`src/queue/`), see Phase 5 section. (The old `@Cron` classes were deleted.)
- Test helpers: `test/helpers.ts` (`createTestApp`, `resetState` truncates all tables, `signup`, `seedCatalog`, `listingBody`,
  `uploadImage`). Use `resetState` (TRUNCATE ... CASCADE), not `user.deleteMany`, because of FK Restrict from listings.

### Database (migrations in `prisma/migrations/`)
init (platform_settings + pg_trgm/unaccent extensions) -> auth (users, user_sessions, oauth_accounts) ->
catalog_users_locations (user_profiles, categories, category_attributes, locations, admin_audit_logs) ->
listings (listings, listing_images, partial unique index for one cover, price/lat-lng checks).

## State at end of Phase 4 (Discovery)
- **79 unit tests, 126 e2e tests** green (6 suites; new: `test/discovery.e2e-spec.ts`). Build passes.
- Migration `discovery`: `favorites`, `search_history`, `listing_views`; raw SQL for `listings.search_vector` (trigger-maintained,
  `simple` config, weights title A / brand B / category+city names C / description D), `immutable_unaccent()`, GIN indexes
  (vector, trigram on title, trigram on search_history.normalized) and partial indexes for ACTIVE rows.
  `prisma migrate dev` hung in this non-interactive shell AFTER applying; use `--create-only` + `migrate deploy` instead.
- Search: `src/search/` (`SearchProvider` interface + `PostgresSearchProvider`, `SearchService`, history/trending/suggestions).
  `GET /search` and `GET /listings` share it. Fuzzy fallback (every word `<%` title, threshold 0.45) only when the exact query has 0 hits;
  `meta.fuzzy=true`. Ids+total cached in Redis for `search.cacheTtlSeconds` (tests set it to 0). Prisma sends ints as bigint:
  cast params (`::int`) in raw SQL.
- Favorites: `src/favorites/`; counter changes in the same transaction; add only for ACTIVE non-own listings; list hides invisible ones.
  `DomainEvents` (`src/common/events/`, global) emits `favorite.added|removed` - Phase 5 notifications should subscribe.
- Views: `ListingViewsService` (`src/listings/`) - recorded fire-and-forget from `GET /listings/:id`, Redis NX dedupe,
  `listing_views` rows, `viewCount` flushed every minute (`flush()` is public so tests call it).
- New settings: `search.cacheTtlSeconds`(30) `search.historyRetentionDays`(90) `views.dedupeMinutes`(30) `views.retentionDays`(90).

### Phase 4 known limitations
- Offset pagination only (no cursor feed). Deep pages and `count(*)` on huge result sets will need keyset pagination / estimates later.
- Search vector includes category/city names as of the listing's last save (renames do not re-index old listings).
- No attribute-level filters (e.g. year, fuel type) yet; no geo/radius search (lat/lng are stored but unused).
- `viewCount` lags up to ~1 min; a crash between increment and HDEL of the flush can double-count a few views.
- Suggestions/trending are not moderated: offensive queries can surface once enough users search them (needs a blocklist in Phase 6/7).
- Fuzzy matching is per title only (not description), and skipped for queries shorter than 3 characters.
- Anonymous view dedupe uses the client IP (HMAC with OTP_PEPPER); behind a proxy `TRUST_PROXY` must be set correctly.

## State at end of Phase 5 (Communication)
- **108 unit tests, 189 e2e tests** (9 suites; new: `chat`, `notifications`, `realtime`). Build passes.
- Migrations: `communication` (conversations, messages, notifications, device_tokens, notification_preferences) and `restore_search_vector`
  (the first one dropped the Phase 4 tsvector column by accident; the second restores it; both are applied everywhere. Squash them before any real deploy).
- **Chat** (`src/chat/`): one `Conversation` per (listing, buyer); `buyerUnread/sellerUnread` counters + `*LastReadAt` + per-side archive.
  `ChatService.send` is the single write path for REST and WebSocket (idempotent via `clientMessageId` unique key, rate limit in Redis, unread counters in the same transaction).
  Messages page backwards by keyset cursor. Rules: can't message own listing, listing must be ACTIVE+allowChat to START; existing chats continue unless the listing is REMOVED/deleted or either account is banned/deleted.
  Phase 6 hook: `ChatService.start`/`send` have a "reject when blocked" comment where user-blocking must be enforced.
- **Realtime** (`src/realtime/`): Socket.IO namespace `/ws`, auth in handshake middleware (token in `auth.token` or Authorization header), rooms `user:<id>` and `session:<id>`.
  `RedisIoAdapter` (set in `configureApp`) for multi-instance; `RealtimeService` subscribes to `DomainEvents` (`message.created`, `conversation.read`, `notification.created`, `session.revoked`).
  `AuthenticatorService.checkSession(userId, sessionId)` re-validates the session every 60 s per socket (the JWT may have expired; the session decides).
  `TokenService` now emits `session.revoked` (logout/revoke/reuse) which drops sockets immediately.
  `@nestjs/platform-socket.io` pins its own socket.io copy, hence `any` in `redis-io.adapter.ts`.
- **Notifications** (`src/notifications/`): `NotificationsListener` maps domain events -> notifications (only place to edit for new triggers);
  `TYPE_CONFIG` decides channels per type; `NotificationsService.dispatch` = dedupe (Redis NX) -> preferences -> in-app rows (+ socket) -> BullMQ jobs `push`/`email`.
  `NotificationsProcessor` delivers (skips NEW_MESSAGE push when the user has a socket open; deletes dead device tokens; email only to verified addresses).
  Listing events now emitted from `ListingsService`: approved, rejected, removed, expired (`expireDue` uses `updateManyAndReturn`), sold, priceChanged.
- **Queues** (`src/queue/`): BullMQ root connection from `REDIS_URL`; `notifications` queue (NotificationsModule) and `maintenance` queue with 7 repeatable jobs (`SCHEDULES` in `maintenance.service.ts`; scheduler is a no-op in NODE_ENV=test; `MaintenanceService.run(name)` is directly testable).
- **Providers**: `PUSH_PROVIDER`/`EMAIL_PROVIDER` console only; production env validation refuses them (like SMS). Tests override both with fakes.
- New settings: `chat.messagesPerMinute`(30) `chat.newConversationsPerDay`(20) `notifications.retentionDays`(90) `devices.maxPerUser`(10).
- Test helpers added: `until`, `sleep`, `liveListing`; `resetState` keeps `bull:*` Redis keys and retries TRUNCATE on deadlock (background listeners may still be writing).

### Phase 5 known limitations
- Image processing is still synchronous inside `POST .../confirm` (not moved to a queue; changing it alters the API contract).
- No real FCM/APNs/SES adapters; email verification and password-reset flows still missing, so email notifications never reach real users (they require `emailVerifiedAt`). SMS is not used for notifications.
- No attachments/images in chat, no message edit/delete, no per-conversation mute, no presence/online endpoint, no delivery receipts (only read receipts per conversation).
- User blocking and reporting of conversations are Phase 6. Until then a user cannot stop a specific buyer from messaging them (only `allowChat=false` per listing).
- Multi-instance behavior (Redis adapter) is wired but only tested with one process.
- Notification fan-out to favoriters is capped at 1000 users per event; notification text is English only (`texts` in `notification-types.ts` is the i18n seam).
- Typing indicators and socket-level rate limits are per-socket/in-memory; message sends are limited per user in Redis.

## State at end of Phase 6 (Trust & safety)
- **115 unit tests, 229 e2e tests** (10 suites; new: `trust`). Build passes.
- Migration `trust_safety` (users.suspendedUntil, listings.soldToId, user_blocks, reports, moderation_actions, moderation_notes, reviews, enum value REVIEW_RECEIVED;
  partial unique index = one unresolved report per reporter+target; CHECKs on rating 1-5 and no self-block).
- Modules: `src/blocks`, `src/moderation` (warn/suspend/ban/restore, notes, history; `ModerationService.record` writes action + audit row), `src/reports`, `src/reviews`, `AuditController` (`GET /admin/audit-logs`, ADMIN).
- Blocking is symmetric for chat (`BlocksService.assertNotBlocked` in `ChatService.start/send`, neutral `USER_BLOCKED` 403) and reviews.
- Reports: evidence snapshot frozen at creation; `resolve` enforces first, then closes (NO_ACTION -> DISMISSED, else RESOLVED); BAN needs ADMIN.
- Reviews: verified = `listing.soldToId == reviewer` (set via optional `buyerId` on mark-sold); else reviewer must have messaged the seller. One review per (reviewer, listing).
- Moderation hierarchy uses `RANK` exported from `roles.guard.ts`. New maintenance job `restore-suspensions` (10 min). New settings: `reports.maxPerDay`, `reports.chatSnapshotMessages`, `reviews.maxPerDay`.
- Phase 6 known limitations: blocked users' listings still appear in search; no appeals; no auto-escalation of multiply-reported content; staff cannot yet list/search users (Phase 7).

## State at end of Phase 7 (Administration)
- **118 unit tests, 246 e2e tests** (11 suites; new: `admin`). Build passes. No DB migration in this phase.
- `src/admin/`: `AdminUsersService` (list/search/detail, role change = SUPER_ADMIN only and never self, force-logout with hierarchy check),
  `AdminSettingsService` + `SettingsService.describeAll/validate/set/reset` (`SETTING_META` holds description + integer range per key; every new setting needs an entry),
  `AnalyticsService` (live SQL: dashboard, zero-filled timeseries over a whitelist of tables, top categories/cities/searches, staff activity).
- Roles: dashboard + user read = MODERATOR; settings, analytics, audit logs, force-logout = ADMIN; role change = SUPER_ADMIN.
- Phase 7 known limitations: analytics are computed live (no caching/rollups); settings changes reach other instances only after the 30 s cache; no user creation/edit/delete by admins;
  no announcements/broadcast notifications; no CSV export.

## State at end of Phase 8 (Production readiness)
- **147 unit tests, 256 e2e tests** (12 suites; new: `security`). Build passes. Docs: `docs/API.md`, `docs/openapi.json` (`npm run docs:openapi`), `docs/DEPLOYMENT.md`, `docs/SECURITY.md`, `docs/OPERATIONS.md`.
- Migration `perf_indexes` (trigram GIN on users.fullName/email and audit_logs.action, partial indexes `listings_featured_idx`, `listings_active_popular_idx`).
  Prisma cannot round-trip btree operator classes (`text_pattern_ops`): use gin_trgm_ops or no declaration. CI runs `prisma migrate diff --exit-code` (currently clean). I edited this migration after applying it locally and fixed the stored checksum in the dev and test DBs; a fresh DB is unaffected.
- Real providers: `SMS_PROVIDER=sns`, `EMAIL_PROVIDER=ses`, `PUSH_PROVIDER=fcm` (FCM HTTP v1 with a signed service-account JWT, no firebase-admin: it added 8 advisories). Selected by factories in `AuthModule` / `NotificationsModule`. **Only unit-tested with mocks.**
- Config: production refuses placeholder secrets, JWT==OTP secret, MinIO creds, http media URL, console providers; Swagger defaults off in production; S3 keys optional (IAM role); `zod` is v4; `prisma` moved to dependencies (the prod image needs the CLI for `migrate deploy`); `compression`, `X-Request-Id`, keep-alive 65 s, NUL-byte middleware (`src/common/middleware`), BullMQ worker `error` listeners.
- Search SQL changed (`PostgresSearchProvider`): `recentQuery` (featured / non-featured branches) and relevance ranking capped to the newest `RANK_CANDIDATES`=1000 matches. Perf scripts: `scripts/perf-seed.sql` (TRUNCATES the DB it runs on: use the test DB only) and `scripts/perf-explain.sql`.
- CI (`.github/workflows/ci.yml`): MinIO service + required env, drift check, audit gate (critical), prod image checks. `deploy.yml` is an untested ECS template (OIDC, one-off migration task).
- Prod image `docker build --target prod` was built and smoke-tested locally: boots with sns/ses/fcm selected, runs as `node`, healthy, Swagger 404, `prisma migrate status` works inside it, SIGTERM exit 0 in 0.6 s. 940 MB (base image + Prisma engines + node_modules).
- Accepted risk: 4 high npm advisories in the Prisma CLI chain (`prisma`, `@prisma/config`, `effect`, `deepmerge-ts`); not reachable at runtime; fix needs Prisma 7/8.

## After Phase 8 (launch checklist and known gaps)
- Never exercised against real services: SNS, SES, FCM, the deploy workflow, CloudFront/S3 bucket policy. Do a staging run first (checklist in `docs/DEPLOYMENT.md`).
- Missing product flows: email verification + password reset (email notifications only reach already-verified addresses), Google/Apple sign-in, phone change.
- Engineering: separate worker process, keyset pagination for deep pages, caching of admin analytics, Terraform/CDK + WAF, Prisma 7/8 upgrade, squash early migrations (`communication` + `restore_search_vector`) before the first production DB.
- Production seeding: the prod image has no ts-node; run `npm run prisma:seed` from a trusted machine through a tunnel.

## Roadmap (all done)

- Phase 8 Production readiness: security review, performance, API docs, AWS deployment docs, CI/CD (the existing GitHub Actions
  workflow needs MinIO/S3 env added before e2e can pass in CI; the `prod` Docker stage is unbuilt/untested).

## Known gaps (carry forward)
- Google/Apple sign-in: only the `oauth_accounts` table exists. Email verification and password reset flows are missing
  (need the Phase 5 email provider). No endpoint to add/change phone number.
- Real SMS gateway adapter (production refuses to boot with the console provider).
- Refresh-token race: two concurrent refreshes with the same token revoke the session (strict by design; clients must serialize).
- Expired `user_sessions` are not purged yet (background job in Phase 5).
- `npm audit` warnings not triaged.
- S3 lifecycle rule for the `uploads/` prefix should be configured in real deployments.

## Deployed to AWS (2026-12-02): budget single server
- Live at **https://api.tijiarat.nextbridgeintelligence.com** (ap-southeast-2, AWS CLI profile `tijiarat`, account 906372887877). One EC2 t3.small running Caddy + API + Postgres 16 + Redis 7 via Docker Compose; images in ECR; media in a private S3 bucket behind CloudFront (`d3u2yyapkgysw2.cloudfront.net`); secrets in SSM; no SSH (SSM only).
- Everything (resource ids, deploy command, backup/restore, how to enable push, limits) is in `deploy/aws-single-server/README.md`. This is NOT the ECS/RDS/ElastiCache design of `docs/DEPLOYMENT.md` and `.github/workflows/deploy.yml`, which targets ECS and does not apply to this server.
- Verified live over the public URL: HTTPS (Let's Encrypt), register, listing, photo upload through the IAM role -> WebP -> CloudFront, `uploads/` denied (403), admin login + approve, search, WebSocket `wss://`, nightly-backup command. Test data was deleted afterwards.
- `PUSH_PROVIDER=disabled` (new option, allowed in production). SNS and SES are configured but both accounts are in AWS sandboxes: SMS/OTP login to real users and emails will not work until that is lifted. Password login works.
- Open items: restore of a backup is untested; single instance = no HA; S3 CORS allows POST from any origin (narrow it once the web origin is known); DNS lives in Namecheap (A record `api.tijiarat` -> Elastic IP 52.64.163.3).
- First admin: admin@nextbridgeintelligence.com, password in SSM `/tijiarat/prod/SEED_ADMIN_PASSWORD` (change after first login).
