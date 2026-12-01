import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { Metric, TimeseriesQueryDto } from './dto/admin.dto';

const DAY_MS = 86_400_000;
/** Whitelist: metric -> table. Only these constants ever reach the SQL text. */
const TABLES: Record<Metric, string> = {
  users: 'users', listings: 'listings', conversations: 'conversations', messages: 'messages',
  reports: 'reports', reviews: 'reviews', views: 'listing_views', searches: 'search_history',
};
const ago = (days: number) => new Date(Date.now() - days * DAY_MS);
const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const startOfUtcWeek = (d: Date) => { const s = startOfUtcDay(d); return new Date(s.getTime() - ((s.getUTCDay() + 6) % 7) * DAY_MS); }; // Monday, like date_trunc('week')

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async overview() {
    const p = this.prisma;
    const d1 = ago(1), d7 = ago(7);
    const [usersTotal, users24, users7, active7, usersByStatus, listingsByStatus, listings24, listings7, openReports, inReview, reports7, hiddenReviews, messages24, conversations7, reviews7, views24] = await Promise.all([
      p.user.count({ where: { deletedAt: null } }),
      p.user.count({ where: { createdAt: { gte: d1 } } }),
      p.user.count({ where: { createdAt: { gte: d7 } } }),
      p.user.count({ where: { lastActiveAt: { gte: d7 }, deletedAt: null } }),
      p.user.groupBy({ by: ['status'], where: { deletedAt: null }, _count: true }),
      p.listing.groupBy({ by: ['status'], where: { deletedAt: null }, _count: true }),
      p.listing.count({ where: { createdAt: { gte: d1 } } }),
      p.listing.count({ where: { createdAt: { gte: d7 } } }),
      p.report.count({ where: { status: 'OPEN' } }),
      p.report.count({ where: { status: 'IN_REVIEW' } }),
      p.report.count({ where: { createdAt: { gte: d7 } } }),
      p.review.count({ where: { status: 'HIDDEN' } }),
      p.message.count({ where: { createdAt: { gte: d1 } } }),
      p.conversation.count({ where: { createdAt: { gte: d7 } } }),
      p.review.count({ where: { createdAt: { gte: d7 } } }),
      p.listingView.count({ where: { createdAt: { gte: d1 } } }),
    ]);
    const map = (rows: { status: string; _count: number }[]) => Object.fromEntries(rows.map((r) => [r.status, r._count]));
    const byListing = map(listingsByStatus);
    return {
      generatedAt: new Date(),
      users: { total: usersTotal, new24h: users24, new7d: users7, active7d: active7, byStatus: map(usersByStatus) },
      listings: { byStatus: byListing, pendingReview: byListing.PENDING_REVIEW ?? 0, new24h: listings24, new7d: listings7 },
      moderation: { openReports, reportsInReview: inReview, reports7d: reports7, hiddenReviews },
      engagement: { messages24h: messages24, newConversations7d: conversations7, reviews7d: reviews7, listingViews24h: views24 },
    };
  }

  /** Counts per UTC day (or Monday-based week) with empty buckets filled with 0, oldest first. */
  async timeseries(q: TimeseriesQueryDto) {
    const table = TABLES[q.metric];
    const unit = q.interval === 'week' ? 'week' : 'day';
    const trunc = unit === 'week' ? startOfUtcWeek : startOfUtcDay;
    const from = trunc(ago(q.days - 1));
    const rows = await this.prisma.$queryRawUnsafe<{ bucket: Date; n: number }[]>(
      `SELECT date_trunc('${unit}', "createdAt") AS bucket, count(*)::int AS n FROM "${table}" WHERE "createdAt" >= $1 GROUP BY 1 ORDER BY 1`, from,
    );
    const counts = new Map(rows.map((r) => [r.bucket.getTime(), r.n]));
    const step = unit === 'week' ? 7 * DAY_MS : DAY_MS;
    const points: { date: string; count: number }[] = [];
    for (let t = from.getTime(); t <= Date.now(); t += step) points.push({ date: new Date(t).toISOString().slice(0, 10), count: counts.get(t) ?? 0 });
    return { metric: q.metric, interval: unit, from: from.toISOString().slice(0, 10), total: points.reduce((s, x) => s + x.count, 0), points };
  }

  async topCategories(q: { days: number; limit: number }) {
    const rows = await this.prisma.listing.groupBy({ by: ['categoryId'], where: { deletedAt: null, createdAt: { gte: ago(q.days) } }, _count: true, orderBy: { _count: { categoryId: 'desc' } }, take: q.limit });
    const names = await this.prisma.category.findMany({ where: { id: { in: rows.map((r) => r.categoryId) } }, select: { id: true, name: true, parent: { select: { name: true } } } });
    const by = new Map(names.map((c) => [c.id, c]));
    return rows.map((r) => ({ categoryId: r.categoryId, name: by.get(r.categoryId)?.name ?? null, parent: by.get(r.categoryId)?.parent?.name ?? null, listings: r._count }));
  }

  async topCities(q: { days: number; limit: number }) {
    const rows = await this.prisma.listing.groupBy({ by: ['cityId'], where: { deletedAt: null, createdAt: { gte: ago(q.days) } }, _count: true, orderBy: { _count: { cityId: 'desc' } }, take: q.limit });
    const names = await this.prisma.location.findMany({ where: { id: { in: rows.map((r) => r.cityId) } }, select: { id: true, name: true } });
    const by = new Map(names.map((c) => [c.id, c.name]));
    return rows.map((r) => ({ cityId: r.cityId, name: by.get(r.cityId) ?? null, listings: r._count }));
  }

  /** `zeroResults` surfaces what users want but cannot find (supply gaps). */
  async topSearches(q: { days: number; limit: number; zeroResults?: boolean }) {
    const rows = await this.prisma.searchHistory.groupBy({
      by: ['normalized'], where: { createdAt: { gte: ago(q.days) }, ...(q.zeroResults && { resultCount: 0 }) },
      _count: true, _avg: { resultCount: true }, orderBy: [{ _count: { normalized: 'desc' } }, { normalized: 'asc' }], take: q.limit,
    });
    return rows.map((r) => ({ query: r.normalized, searches: r._count, avgResults: Math.round((r._avg.resultCount ?? 0) * 10) / 10 }));
  }

  /** Audit-log activity per staff member. */
  async staffActivity(q: { days: number; limit: number }) {
    const rows = await this.prisma.adminAuditLog.groupBy({ by: ['actorId'], where: { createdAt: { gte: ago(q.days) }, actorId: { not: null } }, _count: true, orderBy: { _count: { actorId: 'desc' } }, take: q.limit });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.actorId!) } }, select: { id: true, fullName: true, role: true } });
    const by = new Map(users.map((u) => [u.id, u]));
    return rows.map((r) => ({ actorId: r.actorId, fullName: by.get(r.actorId!)?.fullName ?? null, role: by.get(r.actorId!)?.role ?? null, actions: r._count }));
  }
}
