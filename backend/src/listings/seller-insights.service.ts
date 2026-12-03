import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ListingStatus, Prisma } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-codes';
import { PrismaService } from '../database/prisma.service';
import { STORAGE_PROVIDER, StorageProvider } from '../uploads/storage.provider';
import { OWNER_CARD_INCLUDE, toOwnerCard } from './listing.mapper';
import { dailySeries } from './daily-series';

const TOP = 5;

/** Read-only numbers about one seller's own listings. */
@Injectable()
export class SellerInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  async summary(userId: string) {
    const where: Prisma.ListingWhereInput = { sellerId: userId, deletedAt: null };
    const [groups, topViewed, topFavorited] = await Promise.all([
      this.prisma.listing.groupBy({ by: ['status'], where, _count: { _all: true }, _sum: { viewCount: true, favoriteCount: true } }),
      this.top({ ...where, viewCount: { gt: 0 } }, { viewCount: 'desc' }),
      this.top({ ...where, favoriteCount: { gt: 0 } }, { favoriteCount: 'desc' }),
    ]);
    const byStatus = Object.fromEntries(Object.values(ListingStatus).map((s) => [s, 0])) as Record<ListingStatus, number>;
    let total = 0;
    let views = 0;
    let favorites = 0;
    for (const g of groups) {
      byStatus[g.status] = g._count._all;
      total += g._count._all;
      views += g._sum.viewCount ?? 0;
      favorites += g._sum.favoriteCount ?? 0;
    }
    return { total, byStatus, views, favorites, topViewed, topFavorited };
  }

  /** Counted views per calendar day in Pakistan, for all of the seller's listings or one of them. */
  async views(userId: string, days: number, listingId?: string) {
    if (listingId && !(await this.prisma.listing.findFirst({ where: { id: listingId, sellerId: userId, deletedAt: null }, select: { id: true } }))) {
      throw new NotFoundException({ message: 'Listing not found', code: ErrorCode.NOT_FOUND });
    }
    const series = dailySeries(days, new Date());
    const only = listingId ? Prisma.sql`AND l.id = ${listingId}::uuid` : Prisma.empty;
    // "createdAt" is a UTC timestamp without a zone: read it as UTC, then take the date in Karachi.
    const rows = await this.prisma.$queryRaw<{ day: string; n: number }[]>`
      SELECT to_char((v."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Karachi', 'YYYY-MM-DD') AS day, count(*)::int AS n
      FROM listing_views v
      JOIN listings l ON l.id = v."listingId"
      WHERE l."sellerId" = ${userId}::uuid AND l."deletedAt" IS NULL AND v."createdAt" >= ${series.since} ${only}
      GROUP BY 1`;
    const counts = new Map(rows.map((r) => [r.day, r.n]));
    const points = series.dates.map((date) => ({ date, views: counts.get(date) ?? 0 }));
    return { days, total: points.reduce((sum, p) => sum + p.views, 0), points };
  }

  private async top(where: Prisma.ListingWhereInput, orderBy: Prisma.ListingOrderByWithRelationInput) {
    const rows = await this.prisma.listing.findMany({ where, include: OWNER_CARD_INCLUDE, orderBy: [orderBy, { createdAt: 'desc' }], take: TOP });
    return rows.map((r) => toOwnerCard(r, this.storage));
  }
}
