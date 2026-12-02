import { HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Review } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { BlocksService } from '../blocks/blocks.service';
import { ErrorCode } from '../common/constants/error-codes';
import { DomainEvents } from '../common/events/domain-events.service';
import { Paginated } from '../common/utils/paginated';
import { pageMeta } from '../common/utils/pagination.dto';
import { PrismaService } from '../database/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ModerationService, Actor } from '../moderation/moderation.service';
import { CreateReviewDto, ListReviewsDto, UpdateReviewDto } from './dto/review.dto';

const fail = (status: number, code: ErrorCode, message: string) => new HttpException({ message, code, details: [] }, status);
const notFound = () => new NotFoundException({ message: 'Review not found', code: ErrorCode.NOT_FOUND });
const DAY_MS = 86_400_000;

const INCLUDE = {
  reviewer: { select: { id: true, fullName: true, avatarUrl: true, deletedAt: true } },
  listing: { select: { id: true, slug: true, title: true } },
} satisfies Prisma.ReviewInclude;
type Full = Prisma.ReviewGetPayload<{ include: typeof INCLUDE }>;

const view = (r: Full, own = false) => ({
  id: r.id, rating: r.rating, comment: r.comment, verified: r.verified, reply: r.reply, repliedAt: r.repliedAt, createdAt: r.createdAt, updatedAt: r.updatedAt,
  ...(own && { status: r.status }),
  reviewer: r.reviewer.deletedAt ? { id: null, fullName: 'Deleted user', avatarUrl: null } : { id: r.reviewer.id, fullName: r.reviewer.fullName, avatarUrl: r.reviewer.avatarUrl },
  listing: r.listing,
});

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly events: DomainEvents,
    private readonly blocks: BlocksService,
    private readonly moderation: ModerationService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Buyers review the seller of a listing. "Verified" = the seller marked the listing sold to this very buyer.
   * Otherwise the reviewer must at least have written to the seller about that listing (unverified review).
   */
  async create(reviewerId: string, dto: CreateReviewDto) {
    const reviewer = await this.prisma.user.findUniqueOrThrow({ where: { id: reviewerId }, select: { status: true } });
    if (reviewer.status !== 'ACTIVE') throw fail(403, ErrorCode.ACCOUNT_RESTRICTED, 'Your account is restricted and cannot post reviews');
    const listing = await this.prisma.listing.findFirst({
      where: { id: dto.listingId, deletedAt: null, status: { notIn: ['DRAFT', 'REMOVED'] } },
      select: { id: true, title: true, sellerId: true, soldToId: true, seller: { select: { status: true, deletedAt: true } } },
    });
    if (!listing || listing.seller.deletedAt || listing.seller.status === 'BANNED') throw new NotFoundException({ message: 'Listing not found', code: ErrorCode.NOT_FOUND });
    if (listing.sellerId === reviewerId) throw fail(400, ErrorCode.BAD_REQUEST, 'You cannot review yourself');

    const verified = listing.soldToId === reviewerId;
    if (!verified) {
      const wrote = await this.prisma.message.count({ where: { senderId: reviewerId, conversation: { listingId: listing.id, buyerId: reviewerId, sellerId: listing.sellerId } } });
      if (!wrote) throw fail(403, ErrorCode.FORBIDDEN, 'You can only review a seller after contacting them about this listing');
    }
    if ((await this.blocks.isBlockedEitherWay(reviewerId, listing.sellerId))) throw fail(403, ErrorCode.USER_BLOCKED, 'You cannot review this user');
    const today = await this.prisma.review.count({ where: { reviewerId, createdAt: { gte: new Date(Date.now() - DAY_MS) } } });
    if (today >= (await this.settings.get('reviews.maxPerDay'))) throw fail(429, ErrorCode.RATE_LIMITED, 'You have posted too many reviews today');

    let review: Full;
    try {
      review = await this.prisma.review.create({ data: { listingId: listing.id, reviewerId, revieweeId: listing.sellerId, rating: dto.rating, comment: dto.comment, verified }, include: INCLUDE });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw fail(409, ErrorCode.CONFLICT, 'You have already reviewed this listing');
      throw e;
    }
    this.events.emit('review.created', { reviewId: review.id, revieweeId: listing.sellerId, listingId: listing.id, listingTitle: listing.title, rating: review.rating, verified });
    return view(review, true);
  }

  async update(userId: string, id: string, dto: UpdateReviewDto) {
    const r = await this.own(id, userId);
    if (r.status === 'HIDDEN') throw fail(409, ErrorCode.INVALID_STATE, 'This review was hidden by a moderator and cannot be edited');
    if (dto.rating === undefined && dto.comment === undefined) throw fail(400, ErrorCode.BAD_REQUEST, 'Nothing to update');
    return view(await this.prisma.review.update({ where: { id }, data: { rating: dto.rating, comment: dto.comment }, include: INCLUDE }), true);
  }

  async remove(userId: string, id: string) {
    await this.own(id, userId);
    await this.prisma.review.delete({ where: { id } });
  }

  /** The reviewed seller answers publicly. One reply per review; editable. */
  async reply(userId: string, id: string, reply: string) {
    const r = await this.prisma.review.findFirst({ where: { id, revieweeId: userId, status: 'VISIBLE' } });
    if (!r) throw notFound();
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { status: true } });
    if (me.status !== 'ACTIVE') throw fail(403, ErrorCode.ACCOUNT_RESTRICTED, 'Your account is restricted');
    return view(await this.prisma.review.update({ where: { id }, data: { reply, repliedAt: new Date() }, include: INCLUDE }));
  }

  async removeReply(userId: string, id: string) {
    const r = await this.prisma.review.findFirst({ where: { id, revieweeId: userId } });
    if (!r) throw notFound();
    await this.prisma.review.update({ where: { id }, data: { reply: null, repliedAt: null } });
  }

  // ------------------------------------------------------------------ reads

  /** Public: visible reviews of a seller, newest first. */
  async forUser(userId: string, q: ListReviewsDto) {
    await this.assertUser(userId);
    const where: Prisma.ReviewWhereInput = { revieweeId: userId, status: 'VISIBLE', ...(q.verified !== undefined && { verified: q.verified }) };
    const [rows, total] = await Promise.all([
      this.prisma.review.findMany({ where, include: INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: q.skip, take: q.limit }),
      this.prisma.review.count({ where }),
    ]);
    return new Paginated(rows.map((r) => view(r)), pageMeta(q, total));
  }

  async written(userId: string, q: ListReviewsDto) {
    const where = { reviewerId: userId };
    const [rows, total] = await Promise.all([
      this.prisma.review.findMany({ where, include: INCLUDE, orderBy: { createdAt: 'desc' }, skip: q.skip, take: q.limit }),
      this.prisma.review.count({ where }),
    ]);
    return new Paginated(rows.map((r) => view(r, true)), pageMeta(q, total));
  }

  /** Average, count, verified count and 1..5 distribution (visible reviews only). */
  async summary(userId: string) {
    const rows = await this.prisma.review.groupBy({ by: ['rating', 'verified'], where: { revieweeId: userId, status: 'VISIBLE' }, _count: true });
    const distribution: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
    let count = 0, sum = 0, verifiedCount = 0, verifiedSum = 0;
    for (const r of rows) {
      distribution[String(r.rating)] += r._count;
      count += r._count; sum += r.rating * r._count;
      if (r.verified) { verifiedCount += r._count; verifiedSum += r.rating * r._count; }
    }
    const avg = (s: number, n: number) => (n ? Math.round((s / n) * 10) / 10 : null);
    return { average: avg(sum, count), count, verifiedCount, verifiedAverage: avg(verifiedSum, verifiedCount), distribution };
  }

  // ------------------------------------------------------------------ staff

  async adminList(q: ListReviewsDto & { status?: 'VISIBLE' | 'HIDDEN' }) {
    const where: Prisma.ReviewWhereInput = { status: q.status };
    const [rows, total] = await Promise.all([
      this.prisma.review.findMany({ where, include: INCLUDE, orderBy: { createdAt: 'desc' }, skip: q.skip, take: q.limit }),
      this.prisma.review.count({ where }),
    ]);
    return new Paginated(rows.map((r) => ({ ...view(r, true), revieweeId: r.revieweeId })), pageMeta(q, total));
  }

  async hide(actor: Actor, id: string, reason: string, ctx: { reportId?: string; ip?: string | null } = {}) {
    const r = await this.prisma.review.findUnique({ where: { id } });
    if (!r) throw notFound();
    if (r.status === 'HIDDEN') throw fail(409, ErrorCode.INVALID_STATE, 'Review is already hidden');
    await this.prisma.review.update({ where: { id }, data: { status: 'HIDDEN' } });
    await this.moderation.record(actor, ctx, { type: 'HIDE_REVIEW', reviewId: id, targetUserId: r.reviewerId, reason });
    return { id, status: 'HIDDEN' as const };
  }

  async unhide(actor: Actor, id: string, ip?: string | null) {
    const r = await this.prisma.review.findUnique({ where: { id } });
    if (!r) throw notFound();
    if (r.status === 'VISIBLE') throw fail(409, ErrorCode.INVALID_STATE, 'Review is not hidden');
    await this.prisma.review.update({ where: { id }, data: { status: 'VISIBLE' } });
    await this.audit.log({ actorId: actor.id, action: 'review.unhide', targetType: 'Review', targetId: id, ip });
    return { id, status: 'VISIBLE' as const };
  }

  // ------------------------------------------------------------------ internals

  private async own(id: string, userId: string): Promise<Review> {
    const r = await this.prisma.review.findFirst({ where: { id, reviewerId: userId } });
    if (!r) throw notFound();
    return r;
  }

  private async assertUser(userId: string) {
    const u = await this.prisma.user.findFirst({ where: { id: userId, deletedAt: null, status: { in: ['ACTIVE', 'SUSPENDED'] } }, select: { id: true } });
    if (!u) throw new NotFoundException({ message: 'User not found', code: ErrorCode.NOT_FOUND });
  }
}
