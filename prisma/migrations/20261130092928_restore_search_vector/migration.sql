-- The auto-generated `communication` migration dropped the hand-written search objects from `discovery`
-- (Prisma did not know about them). The schema now declares them, so this restores them exactly as before.
-- The trigger and immutable_unaccent() were never dropped.

ALTER TABLE "listings" ADD COLUMN "search_vector" tsvector;

-- Backfill (fires listings_search_vector_trg)
UPDATE "listings" SET title = title;

CREATE INDEX "listings_search_vector_idx" ON "listings" USING GIN ("search_vector");
CREATE INDEX "search_history_normalized_trgm_idx" ON "search_history" USING GIN ("normalized" gin_trgm_ops);
