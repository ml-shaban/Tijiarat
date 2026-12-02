import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ErrorCode } from '../common/constants/error-codes';
import { sha256 } from '../common/utils/crypto.util';
import { pageMeta } from '../common/utils/pagination.dto';
import { Paginated } from '../common/utils/paginated';
import { PrismaService } from '../database/prisma.service';
import { CARD_INCLUDE, toCard } from '../listings/listing.mapper';
import { CacheService } from '../redis/cache.service';
import { SettingsService } from '../settings/settings.service';
import { STORAGE_PROVIDER, StorageProvider } from '../uploads/storage.provider';
import { SearchQueryDto } from './dto/search.dto';
import { normalizeText } from './query-text';
import { SearchHistoryService } from './search-history.service';
import { SEARCH_PROVIDER, SearchHits, SearchParams, SearchProvider } from './search.provider';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMPTY: SearchHits = { ids: [], total: 0, fuzzy: false };

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly settings: SettingsService,
    private readonly history: SearchHistoryService,
    @Inject(SEARCH_PROVIDER) private readonly provider: SearchProvider,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  async search(q: SearchQueryDto, userId?: string) {
    if (q.minPrice != null && q.maxPrice != null && q.minPrice > q.maxPrice) {
      throw new BadRequestException({ message: 'minPrice cannot be greater than maxPrice', code: ErrorCode.VALIDATION_ERROR });
    }
    const text = q.q ? normalizeText(q.q) : undefined;
    const ref = q.subcategory ?? q.category;
    let categoryId: string | undefined;
    if (ref) {
      categoryId = (await this.resolveCategory(ref)) ?? undefined;
      if (!categoryId) return this.respond(q, EMPTY); // unknown or inactive category: nothing to show
    }

    const params: SearchParams = {
      text: text || undefined, categoryId, provinceId: q.province, cityId: q.city, areaId: q.area,
      minPrice: q.minPrice, maxPrice: q.maxPrice, condition: q.condition, brand: q.brand?.toLowerCase(), negotiable: q.negotiable, featured: q.featured,
      postedWithinDays: q.postedWithinDays, sort: q.sort ?? (text ? 'relevance' : 'recent'), offset: q.skip, limit: q.limit,
    };

    const hits = await this.hits(params);
    if (q.page === 1 && text) {
      const { q: _q, page: _p, limit: _l, ...filters } = q as unknown as Record<string, unknown>;
      void this.history.record(userId, q.q!, Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined && typeof v !== 'function')), hits.total);
    }
    return this.respond(q, hits);
  }

  /** Cards for the given ids, in the same order; ids that vanished meanwhile are dropped. */
  private async respond(q: SearchQueryDto, hits: SearchHits) {
    const rows = hits.ids.length ? await this.prisma.listing.findMany({ where: { id: { in: hits.ids }, status: 'ACTIVE', deletedAt: null }, include: CARD_INCLUDE }) : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const items = hits.ids.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => !!r).map((r) => toCard(r, this.storage));
    return new Paginated(items, { ...pageMeta(q, hits.total), ...(hits.fuzzy && { fuzzy: true }) });
  }

  /** Ids + total are cached briefly (public data, identical for everyone); cards are always loaded fresh. */
  private async hits(params: SearchParams): Promise<SearchHits> {
    const ttl = await this.settings.get('search.cacheTtlSeconds');
    if (ttl <= 0) return this.provider.search(params);
    return this.cache.getOrSet(`cache:search:${sha256(JSON.stringify(params))}`, ttl, () => this.provider.search(params));
  }

  private async resolveCategory(ref: string): Promise<string | null> {
    const c = await this.prisma.category.findFirst({ where: { isActive: true, deletedAt: null, ...(UUID.test(ref) ? { id: ref } : { slug: ref.toLowerCase() }) }, select: { id: true } });
    return c?.id ?? null;
  }

  async suggestions(prefix: string, limit = 8): Promise<{ suggestions: string[] }> {
    const p = normalizeText(prefix);
    if (p.length < 2) return { suggestions: [] };
    const popular = await this.history.popularMatching(p, limit);
    const out = [...popular];
    if (out.length < limit) {
      const titles = await this.provider.suggestTitles(p, limit);
      for (const t of titles) if (out.length < limit && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
    }
    return { suggestions: out };
  }
}
