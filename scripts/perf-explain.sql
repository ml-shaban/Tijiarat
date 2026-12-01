-- Plans and timings for the hot read paths, against data from perf-seed.sql.
\set ON_ERROR_STOP on
SELECT id AS cat FROM categories WHERE "parentId" IS NOT NULL LIMIT 1 \gset
SELECT id AS city FROM locations WHERE type = 'CITY' LIMIT 1 \gset
SELECT id AS uid FROM users OFFSET 500 LIMIT 1 \gset
SELECT "sellerId" AS sid FROM listings WHERE status = 'ACTIVE' LIMIT 1 \gset
SELECT id AS cid FROM conversations WHERE "buyerId" = :'uid' LIMIT 1 \gset
\pset pager off
\echo '== 1 browse recent (page 1): featured / non-featured branches'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT x.id FROM (
 (SELECT l.id, 1 AS f, l."publishedAt" FROM listings l WHERE l.status='ACTIVE' AND l."deletedAt" IS NULL AND (l."expiresAt" IS NULL OR l."expiresAt" > now()) AND EXISTS (SELECT 1 FROM users u WHERE u.id=l."sellerId" AND u."deletedAt" IS NULL AND u.status IN ('ACTIVE','SUSPENDED')) AND (l."featuredUntil" IS NOT NULL AND l."featuredUntil" > now()) ORDER BY l."publishedAt" DESC, l.id LIMIT 20)
 UNION ALL
 (SELECT l.id, 0 AS f, l."publishedAt" FROM listings l WHERE l.status='ACTIVE' AND l."deletedAt" IS NULL AND (l."expiresAt" IS NULL OR l."expiresAt" > now()) AND EXISTS (SELECT 1 FROM users u WHERE u.id=l."sellerId" AND u."deletedAt" IS NULL AND u.status IN ('ACTIVE','SUSPENDED')) AND NOT (l."featuredUntil" IS NOT NULL AND l."featuredUntil" > now()) ORDER BY l."publishedAt" DESC, l.id LIMIT 20)
) x ORDER BY x.f DESC, x."publishedAt" DESC, x.id LIMIT 20 OFFSET 0;
\echo '== 2 browse by city + price filter'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT l.id FROM listings l WHERE l.status='ACTIVE' AND l."deletedAt" IS NULL AND (l."expiresAt" IS NULL OR l."expiresAt" > now()) AND l."cityId" = :'city' AND l.price BETWEEN 100000 AND 900000 ORDER BY l."publishedAt" DESC NULLS LAST, l.id LIMIT 20;
\echo '== 3 full-text search, relevance, ranking only the newest 1000 matches'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT l.id FROM (SELECT l.id, l."publishedAt", l."featuredUntil", l.search_vector FROM listings l WHERE l.status='ACTIVE' AND l."deletedAt" IS NULL AND l.search_vector @@ to_tsquery('simple', immutable_unaccent('honda:* & civic:*')) ORDER BY (l."featuredUntil" IS NOT NULL AND l."featuredUntil" > now()) DESC, l."publishedAt" DESC NULLS LAST, l.id LIMIT 1000) l ORDER BY (l."featuredUntil" IS NOT NULL AND l."featuredUntil" > now()) DESC, ts_rank_cd(l.search_vector, to_tsquery('simple', immutable_unaccent('honda:* & civic:*')), 1) DESC, l."publishedAt" DESC NULLS LAST, l.id LIMIT 20;
\echo '== 4 full-text count'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT count(*) FROM listings l WHERE l.status='ACTIVE' AND l."deletedAt" IS NULL AND l.search_vector @@ to_tsquery('simple', immutable_unaccent('honda:* & civic:*'));
\echo '== 5 fuzzy title match'
SET pg_trgm.word_similarity_threshold = 0.45;
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT l.id FROM listings l WHERE l.status='ACTIVE' AND l."deletedAt" IS NULL AND 'civc' <% immutable_unaccent(lower(l.title)) ORDER BY word_similarity('civc', immutable_unaccent(lower(l.title))) DESC LIMIT 20;
\echo '== 6 seller public listings'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT l.id FROM listings l WHERE l."sellerId" = :'sid' AND l."deletedAt" IS NULL AND l.status IN ('ACTIVE','SOLD') ORDER BY l."publishedAt" DESC NULLS LAST LIMIT 20;
\echo '== 7 my conversations'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT id FROM conversations WHERE ("buyerId" = :'uid' AND "buyerArchivedAt" IS NULL) OR ("sellerId" = :'uid' AND "sellerArchivedAt" IS NULL) ORDER BY "lastMessageAt" DESC, id DESC LIMIT 20;
\echo '== 8 message history page'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT id FROM messages WHERE "conversationId" = :'cid' ORDER BY "createdAt" DESC, id DESC LIMIT 31;
\echo '== 9 notifications + unread'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT id FROM notifications WHERE "userId" = :'uid' ORDER BY "createdAt" DESC LIMIT 20;
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT count(*) FROM notifications WHERE "userId" = :'uid' AND "readAt" IS NULL;
\echo '== 10 admin report queue (open, oldest first)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT id FROM reports WHERE status = 'OPEN' ORDER BY "createdAt" ASC, id LIMIT 20;
\echo '== 11 audit log newest first / by actor'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT id FROM admin_audit_logs ORDER BY "createdAt" DESC, id DESC LIMIT 20;
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT id FROM admin_audit_logs WHERE action LIKE 'moderation.%' ORDER BY "createdAt" DESC LIMIT 20;
\echo '== 12 admin user search (contains)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT id FROM users WHERE "fullName" ILIKE '%User 77%' OR email ILIKE '%User 77%' ORDER BY "createdAt" DESC LIMIT 20;
\echo '== 13 trending searches (7d)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT normalized, count(*) FROM search_history WHERE "createdAt" > now() - interval '7 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 10;
\echo '== 15 popular sort'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT l.id FROM listings l WHERE l.status='ACTIVE' AND l."deletedAt" IS NULL ORDER BY l."viewCount" DESC, l."publishedAt" DESC NULLS LAST, l.id LIMIT 20;
\echo '== 14 expire sweep'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT id FROM listings WHERE status = 'ACTIVE' AND "expiresAt" < now() LIMIT 1000;
