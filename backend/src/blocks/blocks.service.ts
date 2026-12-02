import { HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '../common/constants/error-codes';
import { Paginated } from '../common/utils/paginated';
import { PageMeta } from '../common/utils/paginated';
import { pageMeta } from '../common/utils/pagination.dto';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class BlocksService {
  constructor(private readonly prisma: PrismaService) {}

  async block(blockerId: string, blockedId: string) {
    if (blockerId === blockedId) throw new HttpException({ message: 'You cannot block yourself', code: ErrorCode.BAD_REQUEST, details: [] }, 400);
    const target = await this.prisma.user.findFirst({ where: { id: blockedId, deletedAt: null }, select: { id: true } });
    if (!target) throw new NotFoundException({ message: 'User not found', code: ErrorCode.NOT_FOUND });
    // Idempotent: blocking twice is not an error.
    await this.prisma.userBlock.upsert({ where: { blockerId_blockedId: { blockerId, blockedId } }, create: { blockerId, blockedId }, update: {} });
    return { blocked: true };
  }

  async unblock(blockerId: string, blockedId: string) {
    await this.prisma.userBlock.deleteMany({ where: { blockerId, blockedId } });
    return { blocked: false };
  }

  async list(userId: string, q: { page: number; limit: number; skip: number }) {
    const where = { blockerId: userId, blocked: { deletedAt: null } };
    const [rows, total] = await Promise.all([
      this.prisma.userBlock.findMany({ where, orderBy: { createdAt: 'desc' }, skip: q.skip, take: q.limit, include: { blocked: { select: { id: true, fullName: true, avatarUrl: true } } } }),
      this.prisma.userBlock.count({ where }),
    ]);
    return new Paginated(rows.map((r) => ({ ...r.blocked, blockedAt: r.createdAt })), pageMeta(q, total) as PageMeta);
  }

  /** True when either user has blocked the other (blocking is symmetric for contact purposes). */
  async isBlockedEitherWay(a: string, b: string): Promise<boolean> {
    return (await this.prisma.userBlock.count({ where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] } })) > 0;
  }

  /** Throws the same neutral error for both directions, so a blocked user cannot tell who blocked whom. */
  async assertNotBlocked(a: string, b: string): Promise<void> {
    if (await this.isBlockedEitherWay(a, b)) throw new HttpException({ message: 'You cannot message this user', code: ErrorCode.USER_BLOCKED, details: [] }, 403);
  }
}
