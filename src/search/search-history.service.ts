import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { CacheService } from '../redis/cache.service';
import { SettingsService } from '../settings/settings.service';
import { normalizeText } from './query-text';

const TRENDING_KEY = 'cache:search:trending';
const MIN_QUERY = 2;

@Injectable()
export class SearchHistoryService {
  private readonly logger = new Logger(SearchHistoryService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly settings: SettingsService,
  ) {}

  /** Fire-and-forget: never delays or fails a search. */
  record(userId: string | undefined, query: string, filters: Record<string, unknown>, resultCount: number): Promise<void> {
    const normalized = normalizeText(query);
    if (normalized.length < MIN_QUERY) return Promise.resolve();
    return this.prisma.searchHistory
      .create({ data: { userId: userId ?? null, query: query.slice(0, 100), normalized: normalized.slice(0, 100), filters: filters as Prisma.InputJsonValue, resultCount } })
      .then(() => undefined)
      .catch((err) => this.logger.warn({ err }, 'search history write failed'));
  }

  /** Most recent distinct queries of the user. */
  async mine(userId: string, limit: number) {
    const rows = await this.prisma.$queryRaw<{ query: string; at: Date }[]>`
      SELECT DISTINCT ON (normalized) query, "createdAt" AS at FROM search_history WHERE "userId" = ${userId}::uuid
      ORDER BY normalized, "createdAt" DESC`;
    return rows.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit).map((r) => ({ query: r.query, searchedAt: r.at }));
  }

  async clearMine(userId: string): Promise<{ deleted: number }> {
    return { deleted: (await this.prisma.searchHistory.deleteMany({ where: { userId } })).count };
  }

  /** Popular queries of the last 7 days that returned results. Cached; public data. */
  trending(limit: number) {
    return this.cache
      .getOrSet<{ query: string; searches: number }[]>(TRENDING_KEY, 300, async () => {
        const rows = await this.prisma.$queryRaw<{ query: string; n: bigint }[]>`
          SELECT normalized AS query, count(*) AS n FROM search_history
          WHERE "createdAt" > now() - interval '7 days' AND "resultCount" > 0
          GROUP BY normalized ORDER BY n DESC, normalized LIMIT 20`;
        return rows.map((r) => ({ query: r.query, searches: Number(r.n) }));
      })
      .then((all) => all.slice(0, limit));
  }

  /** Past successful queries starting with the prefix, most searched first. */
  async popularMatching(prefix: string, limit: number): Promise<string[]> {
    const like = `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await this.prisma.$queryRaw<{ query: string }[]>`
      SELECT normalized AS query FROM search_history WHERE "resultCount" > 0 AND normalized LIKE ${like}
      GROUP BY normalized ORDER BY count(*) DESC, normalized LIMIT ${limit}`;
    return rows.map((r) => r.query);
  }

  async purgeOld(): Promise<number> {
    const days = await this.settings.get('search.historyRetentionDays');
    return (await this.prisma.searchHistory.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - days * 86_400_000) } } })).count;
  }
}
