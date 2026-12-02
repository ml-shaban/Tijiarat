import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { escapeLike, normalizeText, queryTerms, toTsQuery } from './query-text';
import { SearchHits, SearchParams, SearchProvider } from './search.provider';

// Per word: share of its trigrams that must appear in the title (a one-letter typo scores ~0.5, unrelated words well below).
const FUZZY_THRESHOLD = 0.45;
const { sql, join } = Prisma;

/** Only live listings of sellers who are allowed to be seen. */
const BASE = sql`l."status" = 'ACTIVE' AND l."deletedAt" IS NULL AND (l."expiresAt" IS NULL OR l."expiresAt" > now())
  AND EXISTS (SELECT 1 FROM users u WHERE u.id = l."sellerId" AND u."deletedAt" IS NULL AND u."status" IN ('ACTIVE', 'SUSPENDED'))`;

const TITLE = sql`immutable_unaccent(lower(l."title"))`;

export function filterClauses(p: SearchParams): Prisma.Sql[] {
  const c: Prisma.Sql[] = [];
  if (p.categoryId) {
    c.push(sql`l."categoryId" IN (WITH RECURSIVE t AS (SELECT id FROM categories WHERE id = ${p.categoryId}::uuid
      UNION ALL SELECT c.id FROM categories c JOIN t ON c."parentId" = t.id) SELECT id FROM t)`);
  }
  if (p.provinceId) c.push(sql`l."cityId" IN (SELECT id FROM locations WHERE "parentId" = ${p.provinceId}::uuid)`);
  if (p.cityId) c.push(sql`l."cityId" = ${p.cityId}::uuid`);
  if (p.areaId) c.push(sql`l."locationId" = ${p.areaId}::uuid`);
  if (p.minPrice != null) c.push(sql`l."price" >= ${p.minPrice}`);
  if (p.maxPrice != null) c.push(sql`l."price" <= ${p.maxPrice}`);
  if (p.condition) c.push(sql`l."condition" = ${p.condition}::"ListingCondition"`);
  if (p.brand) c.push(sql`immutable_unaccent(lower(l."brand")) = immutable_unaccent(${p.brand.toLowerCase()})`);
  if (p.negotiable != null) c.push(sql`l."negotiable" = ${p.negotiable}`);
  if (p.featured != null) c.push(p.featured ? FEATURED : sql`NOT ${FEATURED}`);
  if (p.postedWithinDays) c.push(sql`l."publishedAt" >= now() - make_interval(days => ${p.postedWithinDays}::int)`);
  return c;
}

/** Relevance ranking costs ~0.1 ms per row (it reads each tsvector), so only the newest N matches are ranked: a very common word cannot turn one search into seconds of CPU. */
export const RANK_CANDIDATES = 1000;

const where = (parts: Prisma.Sql[]) => join([BASE, ...parts], ' AND ');
const FEATURED = sql`(l."featuredUntil" IS NOT NULL AND l."featuredUntil" > now())`;

@Injectable()
export class PostgresSearchProvider implements SearchProvider {
  constructor(private readonly prisma: PrismaService) {}

  async search(p: SearchParams): Promise<SearchHits> {
    const tsq = p.text ? toTsQuery(p.text) : null;
    const filters = filterClauses(p);

    // Text that contains nothing searchable (only punctuation) matches nothing.
    if (p.text && !tsq) return { ids: [], total: 0, fuzzy: false };
    if (!tsq) return { ...(await this.run(p, filters, null)), fuzzy: false };

    const exact = await this.run(p, filters, { match: sql`l."search_vector" @@ to_tsquery('simple', immutable_unaccent(${tsq}))`, rank: sql`ts_rank_cd(l."search_vector", to_tsquery('simple', immutable_unaccent(${tsq})), 1)` });
    if (exact.total > 0 || normalizeText(p.text!).length < 3) return { ...exact, fuzzy: false };

    // Nothing matched exactly: fall back to typo-tolerant matching. EVERY word must fuzzy-match the title
    // (trigram word similarity), so two unrelated words do not borrow each other's listings.
    const terms = queryTerms(p.text!);
    const fuzzy = await this.run(p, filters, {
      match: join(terms.map((t) => sql`${t} <% ${TITLE}`), ' AND '),
      rank: sql`(${join(terms.map((t) => sql`word_similarity(${t}, ${TITLE})`), ' + ')}) / ${terms.length}`,
      threshold: true,
    });
    return { ...fuzzy, fuzzy: fuzzy.total > 0 };
  }

  private async run(p: SearchParams, filters: Prisma.Sql[], text: { match: Prisma.Sql; rank: Prisma.Sql; threshold?: boolean } | null): Promise<Omit<SearchHits, 'fuzzy'>> {
    const w = where(text ? [text.match, ...filters] : filters);
    const rank = text ? text.rank : sql`0`;
    const order = this.orderBy(p, text ? rank : null);
    const plainRecent = !text && (p.sort === 'recent' || p.sort === 'relevance');
    const cappedRelevance = !!text && !text.threshold && p.sort === 'relevance';
    const [rows, total] = await this.prisma.$transaction(async (tx) => {
      // <% compares against this threshold; transaction-local so it never leaks to other queries.
      if (text?.threshold) await tx.$executeRawUnsafe(`SET LOCAL pg_trgm.word_similarity_threshold = ${FUZZY_THRESHOLD}`);
      const ids = await tx.$queryRaw<{ id: string }[]>(
        plainRecent ? this.recentQuery(w, p)
        : cappedRelevance ? sql`SELECT l."id" FROM (SELECT l."id", l."publishedAt", l."featuredUntil", l."search_vector" FROM listings l WHERE ${w} ORDER BY ${FEATURED} DESC, l."publishedAt" DESC NULLS LAST, l."id" LIMIT ${RANK_CANDIDATES}) l ORDER BY ${order} LIMIT ${p.limit} OFFSET ${p.offset}`
        : sql`SELECT l."id" FROM listings l WHERE ${w} ORDER BY ${order} LIMIT ${p.limit} OFFSET ${p.offset}`);
      const count = await tx.$queryRaw<{ n: bigint }[]>(sql`SELECT count(*) AS n FROM listings l WHERE ${w}`);
      return [ids, Number(count[0].n)] as const;
    });
    return { ids: rows.map((r) => r.id), total };
  }

  /**
   * "Featured first, then newest" cannot use an index as one ORDER BY, so it is two index-friendly branches (featured / not featured,
   * each newest-first with a LIMIT of offset+limit) merged and cut to the page. ACTIVE listings always have publishedAt, so the plain
   * `DESC` below matches the (status, publishedAt DESC) index.
   */
  private recentQuery(w: Prisma.Sql, p: SearchParams): Prisma.Sql {
    const cap = p.offset + p.limit;
    return sql`SELECT x."id" FROM (
      (SELECT l."id", 1 AS f, l."publishedAt" FROM listings l WHERE ${w} AND ${FEATURED} ORDER BY l."publishedAt" DESC, l."id" LIMIT ${cap})
      UNION ALL
      (SELECT l."id", 0 AS f, l."publishedAt" FROM listings l WHERE ${w} AND NOT ${FEATURED} ORDER BY l."publishedAt" DESC, l."id" LIMIT ${cap})
    ) x ORDER BY x.f DESC, x."publishedAt" DESC, x."id" LIMIT ${p.limit} OFFSET ${p.offset}`;
  }

  /** Featured listings are boosted everywhere except explicit price/popularity sorts. Ties end on id so pages never overlap. */
  private orderBy(p: SearchParams, rank: Prisma.Sql | null): Prisma.Sql {
    const sort = p.sort === 'relevance' && !rank ? 'recent' : p.sort;
    switch (sort) {
      case 'price_asc': return sql`l."price" ASC, l."id"`;
      case 'price_desc': return sql`l."price" DESC, l."id"`;
      case 'popular': return sql`l."viewCount" DESC, l."publishedAt" DESC NULLS LAST, l."id"`;
      case 'relevance': return sql`${FEATURED} DESC, ${rank!} DESC, l."publishedAt" DESC NULLS LAST, l."id"`;
      default: return sql`${FEATURED} DESC, l."publishedAt" DESC NULLS LAST, l."id"`;
    }
  }

  async suggestTitles(prefix: string, limit: number): Promise<string[]> {
    const like = `%${escapeLike(prefix)}%`;
    const rows = await this.prisma.$queryRaw<{ title: string }[]>(sql`
      SELECT title FROM (
        SELECT DISTINCT ON (immutable_unaccent(lower(l."title"))) l."title" AS title, similarity(${TITLE}, ${prefix}) AS sim
        FROM listings l
        WHERE ${BASE} AND ${TITLE} LIKE ${like}
        ORDER BY immutable_unaccent(lower(l."title")), l."publishedAt" DESC NULLS LAST
      ) d ORDER BY sim DESC, title LIMIT ${limit}`);
    return rows.map((r) => r.title);
  }
}
