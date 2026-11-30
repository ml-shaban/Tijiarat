# Tijiarat Backend: Handoff (end of Phase 3, ready for Phase 4)

Written 2026-11-30. Phases 1-3 are done and verified. Next up: **Phase 4 (Discovery)**.

## What this project is
Centralized REST + WebSocket backend for the Tijiarat classifieds marketplace (web, Android, iOS).
NestJS 11 / TypeScript / Prisma 6 / PostgreSQL 16 / Redis 7 / Node 22 (modular monolith).
The original master spec (8 phases) was given by the user; the phase list is at the bottom.

## Environment quirks (important)
- **Host Node is v18, so everything runs in Docker (node:22).** Use this helper for any npm/prisma/jest command:
  ```bash
  cd /home/rizwan/Desktop/shaban-work/tijiarat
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
- **ESM trap:** newest `@nestjs/jwt` (12) and `@nestjs/schedule` (12) are ESM-only and break Jest/CommonJS.
  Pinned: `@nestjs/jwt@11.0.2`, `@nestjs/schedule@6.1.2`. Check module format before adding Nest add-ons
  (likely relevant for `@nestjs/bullmq`, `@nestjs/websockets`, `@nestjs/platform-socket.io` in Phase 5).
- `.env` is git-ignored and holds local-only secrets (generated). `.env.example` documents every variable.
- Never run the dev API container as root (compose now sets `user:`) or `dist/` becomes root-owned.
- The project directory is **not a git repository** yet.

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
- Cron: `ListingTasksService` (expire listings every 10 min, orphan-upload cleanup hourly, Redis lock, disabled when NODE_ENV=test).
- Test helpers: `test/helpers.ts` (`createTestApp`, `resetState` truncates all tables, `signup`, `seedCatalog`, `listingBody`,
  `uploadImage`). Use `resetState` (TRUNCATE ... CASCADE), not `user.deleteMany`, because of FK Restrict from listings.

### Database (migrations in `prisma/migrations/`)
init (platform_settings + pg_trgm/unaccent extensions) -> auth (users, user_sessions, oauth_accounts) ->
catalog_users_locations (user_profiles, categories, category_attributes, locations, admin_audit_logs) ->
listings (listings, listing_images, partial unique index for one cover, price/lat-lng checks).

## Phase 4 plan (Discovery): what to build next
1. **Search** (`GET /api/v1/search`, and `GET /api/v1/listings` browse using the same engine)
   - `SearchProvider` interface + Postgres implementation (so Meilisearch can replace it later).
   - Raw-SQL migration (`--create-only`): `search_vector` tsvector on `listings` (title weight A, brand B, description C,
     maybe category/city names), GIN index, trigger or generated column; trigram GIN index on title/brand (pg_trgm and unaccent
     already enabled). Use `$queryRaw` with parameterization.
   - Query: text (title, description, brand, category, location); filters: minPrice, maxPrice, category (include descendants),
     subcategory, condition, city, area, brand, negotiable, date posted; sorts: recent, price asc/desc, relevance, most viewed.
     Only ACTIVE, non-expired, non-deleted listings of ACTIVE/SUSPENDED sellers; featured listings boosted.
   - Pagination: offset (page/limit/total) for search; consider cursor for the plain feed.
   - Cache popular public queries lightly (public data only); add needed indexes (status+publishedAt, price, cityId...).
2. **Search history / trends**: `SearchHistory` model (userId nullable, query, filters, resultCount), record asynchronously;
   `GET /search/suggestions` (trigram) and trending queries.
3. **Favorites**: `Favorite` model with `@@unique([userId, listingId])`; `POST/DELETE /favorites/:listingId`, `GET /favorites`,
   status check, keep `Listing.favoriteCount` accurate (transaction or counter update); only favoritable if listing is visible.
   (Notifications on price/status change arrive in Phase 5; leave an event hook.)
4. **Listing views**: `ListingView` model (listingId, viewerId?, ipHash/sessionKey, createdAt); count a view once per
   viewer/IP per listing per window using Redis dedupe; write in the background; increment `viewCount` (aggregate periodically);
   do NOT slow down `GET /listings/:id`; owners' own views are not counted.
5. Tests: unit (query builder, filters) + e2e (search relevance, filters, sorts, pagination, typo/trigram, favorites uniqueness and
   counters, view dedupe, visibility rules). Update README, Swagger, and write the Phase 4 report in the usual format.

## Remaining roadmap
- Phase 5 Communication: conversations, messages, Socket.IO gateway (reuse `AuthenticatorService.authenticate(token)` for WS auth),
  notifications (in-app/push/email/SMS), device tokens, BullMQ (move image processing, expiry and cleanup cron to it).
- Phase 6 Trust & safety: reports, moderation actions + notes, reviews (verified vs unverified; needs a "sold to buyer" link),
  user blocking, expand audit logs.
- Phase 7 Administration: dashboard APIs, user management (suspend/ban/restore; banning should hide listings: already hidden by
  visibility rules), settings API over `platform_settings`, analytics.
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
