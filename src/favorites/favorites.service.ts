import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-codes';
import { DomainEvents } from '../common/events/domain-events.service';
import { pageMeta } from '../common/utils/pagination.dto';
import { Paginated } from '../common/utils/paginated';
import { PrismaService } from '../database/prisma.service';
import { CARD_INCLUDE, toCard } from '../listings/listing.mapper';
import { STORAGE_PROVIDER, StorageProvider } from '../uploads/storage.provider';

const SELLER_OK = { status: { in: ['ACTIVE', 'SUSPENDED'] as ('ACTIVE' | 'SUSPENDED')[] }, deletedAt: null };

/** Listings a regular user may see: live, or sold; never deleted/removed/expired; seller not banned. */
const visible = (): Prisma.ListingWhereInput => ({
  deletedAt: null,
  status: { in: ['ACTIVE', 'SOLD'] },
  seller: { is: SELLER_OK },
  OR: [{ status: 'SOLD' }, { expiresAt: null }, { expiresAt: { gt: new Date() } }],
});

@Injectable()
export class FavoritesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: DomainEvents,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /** Idempotent. The unique (userId, listingId) key makes concurrent duplicates harmless, and the counter moves only when a row was really created. */
  async add(userId: string, listingId: string) {
    const listing = await this.prisma.listing.findFirst({ where: { ...visible(), id: listingId, status: 'ACTIVE' }, select: { id: true, sellerId: true } });
    if (!listing) throw new NotFoundException({ message: 'Listing not found', code: ErrorCode.NOT_FOUND });
    if (listing.sellerId === userId) throw new BadRequestException({ message: 'You cannot favorite your own listing', code: ErrorCode.BAD_REQUEST });

    const { created, favoriteCount } = await this.prisma.$transaction(async (tx) => {
      const res = await tx.favorite.createMany({ data: [{ userId, listingId }], skipDuplicates: true });
      const l = res.count
        ? await tx.listing.update({ where: { id: listingId }, data: { favoriteCount: { increment: 1 } }, select: { favoriteCount: true } })
        : await tx.listing.findUniqueOrThrow({ where: { id: listingId }, select: { favoriteCount: true } });
      return { created: res.count > 0, favoriteCount: l.favoriteCount };
    });
    if (created) this.events.emit('favorite.added', { userId, listingId, sellerId: listing.sellerId });
    return { favorited: true, favoriteCount };
  }

  /** Idempotent; works even if the listing is no longer visible, so users can always clean up. */
  async remove(userId: string, listingId: string) {
    const { removed, favoriteCount, sellerId } = await this.prisma.$transaction(async (tx) => {
      const res = await tx.favorite.deleteMany({ where: { userId, listingId } });
      if (res.count) await tx.listing.updateMany({ where: { id: listingId, favoriteCount: { gt: 0 } }, data: { favoriteCount: { decrement: 1 } } });
      const l = await tx.listing.findUnique({ where: { id: listingId }, select: { favoriteCount: true, sellerId: true } });
      return { removed: res.count > 0, favoriteCount: l?.favoriteCount ?? 0, sellerId: l?.sellerId };
    });
    if (removed && sellerId) this.events.emit('favorite.removed', { userId, listingId, sellerId });
    return { favorited: false, favoriteCount };
  }

  /** My favorites, newest first. Listings that became hidden (removed, banned seller, expired) are left out. */
  async list(userId: string, q: { page: number; limit: number; skip: number }) {
    const where: Prisma.FavoriteWhereInput = { userId, listing: { is: visible() } };
    const [rows, total] = await Promise.all([
      this.prisma.favorite.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: q.skip, take: q.limit, include: { listing: { include: CARD_INCLUDE } } }),
      this.prisma.favorite.count({ where }),
    ]);
    return new Paginated(rows.map((r) => ({ ...toCard(r.listing, this.storage), favoritedAt: r.createdAt })), pageMeta(q, total));
  }

  /** Which of these listings have I favorited? */
  async check(userId: string, ids: string[]) {
    const rows = await this.prisma.favorite.findMany({ where: { userId, listingId: { in: ids } }, select: { listingId: true } });
    const set = new Set(rows.map((r) => r.listingId));
    return Object.fromEntries(ids.map((id) => [id, set.has(id)]));
  }
}
