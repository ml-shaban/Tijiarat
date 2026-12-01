-- CreateIndex
CREATE INDEX "admin_audit_logs_action_idx" ON "admin_audit_logs" USING GIN ("action" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "users_fullName_trgm_idx" ON "users" USING GIN ("fullName" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "users_email_trgm_idx" ON "users" USING GIN ("email" gin_trgm_ops);

-- Partial indexes (Prisma cannot model them; it leaves them alone).
-- Featured listings are a tiny minority: this keeps the "featured first" branch of the browse query off a sequential scan.
CREATE INDEX "listings_featured_idx" ON "listings" ("featuredUntil") WHERE "featuredUntil" IS NOT NULL;
-- "Most popular" sort over live listings.
CREATE INDEX "listings_active_popular_idx" ON "listings" ("viewCount" DESC, "publishedAt" DESC) WHERE "status" = 'ACTIVE';
