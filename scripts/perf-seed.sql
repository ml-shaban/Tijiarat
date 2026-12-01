-- Synthetic load for index/plan checks. Run ONLY against a scratch database (it TRUNCATES everything):
--   docker compose exec -T postgres psql -U tijiarat -d tijiarat_test -v ON_ERROR_STOP=1 -f - < scripts/perf-seed.sql
\set ON_ERROR_STOP on
\timing on
TRUNCATE users, locations, categories, listings, conversations, messages, notifications, admin_audit_logs, reports, search_history, reviews RESTART IDENTITY CASCADE;

INSERT INTO locations (id, type, name, slug, "updatedAt") VALUES ('00000000-0000-4000-8000-000000000001', 'COUNTRY', 'Pakistan', 'pakistan', now());
INSERT INTO locations (id, "parentId", type, name, slug, "updatedAt")
  SELECT gen_random_uuid(), '00000000-0000-4000-8000-000000000001', 'CITY', 'City ' || g, 'city-' || g, now() FROM generate_series(1, 30) g;
INSERT INTO categories (id, name, slug, "updatedAt") SELECT gen_random_uuid(), 'Root ' || g, 'root-' || g, now() FROM generate_series(1, 12) g;
INSERT INTO categories (id, "parentId", name, slug, "updatedAt")
  SELECT gen_random_uuid(), r.id, 'Leaf ' || r.slug || '-' || g, 'leaf-' || r.slug || '-' || g, now() FROM categories r, generate_series(1, 5) g WHERE r."parentId" IS NULL;

INSERT INTO users (id, "fullName", email, status, role, "lastActiveAt", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), 'User ' || g, 'u' || g || '@perf.test', 'ACTIVE', 'USER', now() - random() * interval '30 days', now() - random() * interval '365 days', now() FROM generate_series(1, 20000) g;
CREATE TEMP TABLE u AS SELECT id, row_number() OVER () rn FROM users;
CREATE TEMP TABLE c AS SELECT id, row_number() OVER () rn FROM categories WHERE "parentId" IS NOT NULL;
CREATE TEMP TABLE l AS SELECT id, row_number() OVER () rn FROM locations WHERE type = 'CITY';

INSERT INTO listings (id, "sellerId", title, slug, description, "categoryId", price, "locationId", "cityId", status, "publishedAt", "expiresAt", "contentHash", "createdAt", "updatedAt", "viewCount")
  SELECT gen_random_uuid(), u.id, 'Used ' || (ARRAY['Honda Civic','Samsung Galaxy','iPhone','Sofa set','Toyota Corolla','Laptop Dell','Bicycle','Fridge'])[1 + g % 8] || ' ' || g,
         'perf-' || g, 'Well maintained item number ' || g || ' with all documents and accessories included in the box.',
         c.id, 1000 + (random() * 5000000)::int, l.id, l.id,
         (CASE WHEN g % 10 < 7 THEN 'ACTIVE' WHEN g % 10 = 7 THEN 'SOLD' WHEN g % 10 = 8 THEN 'EXPIRED' ELSE 'PENDING_REVIEW' END)::"ListingStatus",
         now() - random() * interval '60 days', now() + interval '20 days', md5(g::text), now() - random() * interval '60 days', now(), (random() * 500)::int
  FROM generate_series(1, 200000) g JOIN u ON u.rn = 1 + g % 20000 JOIN c ON c.rn = 1 + g % 60 JOIN l ON l.rn = 1 + g % 30;

CREATE TEMP TABLE ls AS SELECT id, "sellerId", row_number() OVER () rn FROM listings WHERE status = 'ACTIVE' LIMIT 100000;
INSERT INTO conversations (id, "listingId", "buyerId", "sellerId", "lastMessageAt", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), ls.id, u.id, ls."sellerId", now() - random() * interval '30 days', now(), now()
  FROM ls JOIN u ON u.rn = 1 + (ls.rn * 7) % 20000 WHERE u.id <> ls."sellerId";
INSERT INTO messages (id, "conversationId", "senderId", body, "createdAt")
  SELECT gen_random_uuid(), cv.id, cv."buyerId", 'message ' || g, now() - random() * interval '30 days' FROM conversations cv, generate_series(1, 6) g;

INSERT INTO notifications (id, "userId", type, title, body, "createdAt")
  SELECT gen_random_uuid(), u.id, 'SYSTEM', 'N' || g, 'body', now() - random() * interval '60 days' FROM u, generate_series(1, 15) g;
INSERT INTO admin_audit_logs (id, "actorId", action, "targetType", "targetId", "createdAt")
  SELECT gen_random_uuid(), (SELECT id FROM u WHERE rn = 1), 'listing.approve', 'Listing', g::text, now() - random() * interval '60 days' FROM generate_series(1, 100000) g;
INSERT INTO reports (id, "reporterId", "targetType", "targetId", reason, status, "createdAt", "updatedAt")
  SELECT gen_random_uuid(), u.id, 'LISTING', gen_random_uuid(), 'SPAM', (CASE WHEN g % 5 = 0 THEN 'OPEN' ELSE 'RESOLVED' END)::"ReportStatus", now() - random() * interval '60 days', now()
  FROM generate_series(1, 20000) g JOIN u ON u.rn = g;
INSERT INTO search_history (id, query, normalized, "resultCount", "createdAt")
  SELECT gen_random_uuid(), 'civic ' || g % 500, 'civic ' || g % 500, g % 20, now() - random() * interval '60 days' FROM generate_series(1, 200000) g;
ANALYZE;
SELECT 'users' t, count(*) FROM users UNION ALL SELECT 'listings', count(*) FROM listings UNION ALL SELECT 'conversations', count(*) FROM conversations
UNION ALL SELECT 'messages', count(*) FROM messages UNION ALL SELECT 'notifications', count(*) FROM notifications UNION ALL SELECT 'audit', count(*) FROM admin_audit_logs;
