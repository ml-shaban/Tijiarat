-- CreateTable
CREATE TABLE "favorites" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "favorites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "search_history" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "query" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "filters" JSONB NOT NULL DEFAULT '{}',
    "resultCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "listing_views" (
    "id" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "viewerId" UUID,
    "viewerKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "listing_views_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "favorites_userId_createdAt_idx" ON "favorites"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "favorites_listingId_idx" ON "favorites"("listingId");

-- CreateIndex
CREATE UNIQUE INDEX "favorites_userId_listingId_key" ON "favorites"("userId", "listingId");

-- CreateIndex
CREATE INDEX "search_history_userId_createdAt_idx" ON "search_history"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "search_history_createdAt_normalized_idx" ON "search_history"("createdAt", "normalized");

-- CreateIndex
CREATE INDEX "listing_views_listingId_createdAt_idx" ON "listing_views"("listingId", "createdAt");

-- CreateIndex
CREATE INDEX "listing_views_createdAt_idx" ON "listing_views"("createdAt");

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_history" ADD CONSTRAINT "search_history_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "listing_views" ADD CONSTRAINT "listing_views_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- Full-text + trigram search on listings (hand-written; Prisma cannot model these)
-- ============================================================================

-- unaccent() is only STABLE, so index expressions need an IMMUTABLE wrapper.
CREATE OR REPLACE FUNCTION immutable_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;

ALTER TABLE "listings" ADD COLUMN "search_vector" tsvector;

-- 'simple' config: no stemming, so English, Urdu and Roman-Urdu text behave the same way.
-- Weights: title A, brand B, category + city names C, description D.
CREATE OR REPLACE FUNCTION listings_search_vector_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cat_name  text;
  city_name text;
BEGIN
  SELECT name INTO cat_name FROM categories WHERE id = NEW."categoryId";
  SELECT name INTO city_name FROM locations WHERE id = NEW."cityId";
  NEW.search_vector :=
    setweight(to_tsvector('simple', immutable_unaccent(coalesce(NEW.title, ''))), 'A') ||
    setweight(to_tsvector('simple', immutable_unaccent(coalesce(NEW.brand, ''))), 'B') ||
    setweight(to_tsvector('simple', immutable_unaccent(coalesce(cat_name, '') || ' ' || coalesce(city_name, ''))), 'C') ||
    setweight(to_tsvector('simple', immutable_unaccent(coalesce(NEW.description, ''))), 'D');
  RETURN NEW;
END $$;

CREATE TRIGGER listings_search_vector_trg
  BEFORE INSERT OR UPDATE OF title, brand, description, "categoryId", "cityId" ON "listings"
  FOR EACH ROW EXECUTE FUNCTION listings_search_vector_update();

-- Backfill existing rows (fires the trigger)
UPDATE "listings" SET title = title;

CREATE INDEX "listings_search_vector_idx" ON "listings" USING GIN ("search_vector");
CREATE INDEX "listings_title_trgm_idx" ON "listings" USING GIN (immutable_unaccent(lower("title")) gin_trgm_ops);

-- Browse/sort support for the public feed (only live rows)
CREATE INDEX "listings_active_published_idx" ON "listings" ("publishedAt" DESC) WHERE "status" = 'ACTIVE' AND "deletedAt" IS NULL;
CREATE INDEX "listings_active_price_idx" ON "listings" ("price") WHERE "status" = 'ACTIVE' AND "deletedAt" IS NULL;
CREATE INDEX "listings_active_category_idx" ON "listings" ("categoryId", "publishedAt" DESC) WHERE "status" = 'ACTIVE' AND "deletedAt" IS NULL;

-- Suggestions / trending
CREATE INDEX "search_history_normalized_trgm_idx" ON "search_history" USING GIN ("normalized" gin_trgm_ops);
