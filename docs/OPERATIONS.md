# Operations runbook

## Health and probes

| Probe | Use |
|---|---|
| `GET /api/v1/health/live` | process is up (container health check, ECS) |
| `GET /api/v1/health/ready` | Postgres and Redis reachable (ALB target health). A 503 lists which dependency is down |

## Logs and tracing

One JSON line per request (`pino-http`), with auth headers/passwords/OTPs/tokens redacted. `req.id` equals the `X-Request-Id` response header, so a user-reported id leads straight to the log lines
(CloudWatch Logs Insights: `fields @timestamp, msg | filter req.id = "<id>"`). Unhandled exceptions are logged by `AllExceptionsFilter` with the same id and returned to the client as `500 INTERNAL_ERROR` without internals.

Suggested alarms: HTTP 5xx > 1% for 5 min; ALB target response time p95 > 1 s; unhealthy host count > 0; ECS task restarts; RDS CPU > 80%, `DatabaseConnections` near the limit, free storage < 20%;
ElastiCache memory > 75%; no `maintenance` job completion for 30 min (see below).

## Background jobs

BullMQ on Redis. Queues: `notifications` (push + email delivery, 5 attempts with exponential back-off) and `maintenance` (repeatable jobs: expire listings every 10 min, flush view counts every minute,
orphaned-upload cleanup hourly, purge search history / listing views / notifications / dead sessions nightly, restore ended suspensions every 10 min).
Failed jobs are kept (last 2000) for inspection. The result string of each maintenance job is stored with the job (for example `12 listing(s) expired`), which makes "did it run" a Redis lookup
(a bull-board or Redis CLI check of `bull:maintenance:*`). If Redis is flushed, schedules are re-registered on the next boot.

## Settings that change behaviour without a deploy

`GET/PUT/DELETE /admin/settings/:key` (admin). Listing limits and expiry, upload size, chat/report/review rate limits, search cache TTL, retention periods. Values are validated (type and range) and audited;
other instances pick a change up within 30 s. Anything not covered here (secrets, providers, CORS) is environment configuration and needs a redeploy.

## Capacity and performance

Measured on a laptop-class PostgreSQL 16 container with synthetic data (`scripts/perf-seed.sql`: 20k users, 200k listings, 100k conversations, 600k messages, 300k notifications, 100k audit rows,
200k searches; plans in `scripts/perf-explain.sql`). Server-side execution time of the query, no network, warm cache:

| Path | Before | After |
|---|---|---|
| Browse / search with no text (featured first, then newest), page 1 | 158 ms (parallel seq scan + sort of 140k rows) | **1.7 ms** (index scan per branch, see `PostgresSearchProvider.recentQuery`) |
| Text search, relevance sort, very common word (12.5% of all listings match) | 2.1 s (ranks every match) | **168 ms** (ranks the 1000 newest matches only; the match count stays exact) |
| Text search count, same word | 27 ms | unchanged |
| "Popular" sort | seq scan | **0.8 ms** (partial index) |
| Admin user search by name/email contains | 45 ms (seq scan) | **1.4 ms** (trigram indexes) |
| Audit log filtered by action prefix (`moderation.*`) | 19 ms (seq scan over 100k rows) | trigram index added; **not re-measured at scale** (the table was emptied by the test suites before the re-run) |
| Seller listings, my conversations, message page, notifications, report queue, audit feed, trending, expiry sweep | all already 0.05-0.4 ms (10 ms for trending) | unchanged |

Things to know:
- Relevance ranking only considers the newest 1000 matches of a query. Rare words are unaffected; for an extremely common word, an older but more relevant listing can fall outside the ranked set.
- Offset pagination: page N costs O(N x limit). Fine to a few hundred pages; add keyset pagination if clients start deep-paging.
- `count(*)` totals are cached in Redis for 30 s (`search.cacheTtlSeconds`). The admin dashboard/analytics queries are computed live; if they get heavy, cache them for 60 s or point them at a read replica.
- Image processing (`sharp`) runs inside the request that confirms the upload: it is the main CPU/memory consumer. If it becomes a bottleneck, move it to a queue (changes the API contract: confirm would return 202).
- Re-run the seed + explain scripts after adding indexes or changing a hot query:
  `docker compose exec -T postgres psql -U tijiarat -d tijiarat_test -f - < scripts/perf-seed.sql` (this **truncates** the scratch DB), then the same with `scripts/perf-explain.sql`.

## Database maintenance

- Backups: RDS automated backups + PITR. Test restores quarterly.
- Autovacuum defaults are adequate at this size. `listings`, `messages`, `notifications`, `search_history`, `listing_views` and `admin_audit_logs` are the growth tables; the first four have retention jobs, `admin_audit_logs` and `messages` are kept forever (decide a retention policy with legal/product before they reach tens of millions of rows; partitioning by month is the upgrade path).
- Squash the early development migrations (`communication` + `restore_search_vector`) into one before the first production database is created; after that, never edit an applied migration.
- Prisma + hand-written SQL: always read the generated SQL for `DROP` statements before applying. CI runs `prisma migrate diff ... --exit-code` so a schema.prisma change without a migration fails the build. Indexes Prisma cannot express (partial indexes) are created in raw SQL inside migrations and are ignored by Prisma.

## Incident quick reference

| Symptom | Likely cause / action |
|---|---|
| Everyone gets 429 | `TRUST_PROXY` wrong (all clients share the load balancer's IP). Fix the variable, redeploy |
| 502s from the ALB sporadically | Keep-alive mismatch (fixed in the app: 65 s) or tasks being killed: check ECS events and memory (OOM on image processing) |
| Notifications/emails not arriving | Check `bull:notifications` failed jobs; check SES sandbox / SNS spend limit; check `FCM_SERVICE_ACCOUNT_JSON` validity (a bad key fails the OAuth exchange loudly in logs) |
| Listings never expire / view counts frozen | Maintenance jobs not running: Redis flushed or unreachable. Restart a task to re-register the schedules |
| Search results stale | `search.cacheTtlSeconds` (30 s default); set 0 temporarily via the settings API |
| User cannot sign in, says blocked | Status BANNED/DEACTIVATED: `GET /admin/users/:id` then `POST /admin/users/:id/restore` (admin) |
| Need to sign someone out now | `POST /admin/users/:id/force-logout` (admin); sockets drop immediately |
