import { HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ErrorCode } from '../common/constants/error-codes';
import { DomainEvents } from '../common/events/domain-events.service';
import { RANK } from '../common/guards/roles.guard';
import { Paginated } from '../common/utils/paginated';
import { pageMeta } from '../common/utils/pagination.dto';
import { PrismaService } from '../database/prisma.service';
import { AdminUsersQueryDto } from './dto/admin.dto';

const fail = (status: number, code: ErrorCode, message: string) => new HttpException({ message, code, details: [] }, status);
type Actor = { id: string; role: Role };

/** Never includes passwordHash or other auth secrets. */
const LIST_SELECT = {
  id: true, fullName: true, email: true, phone: true, avatarUrl: true, role: true, status: true, suspendedUntil: true,
  emailVerifiedAt: true, phoneVerifiedAt: true, lastActiveAt: true, createdAt: true, deletedAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: DomainEvents,
  ) {}

  async list(q: AdminUsersQueryDto) {
    const where: Prisma.UserWhereInput = {
      role: q.role, status: q.status,
      ...(q.phoneVerified !== undefined && { phoneVerifiedAt: q.phoneVerified ? { not: null } : null }),
      ...(q.q && { OR: [{ fullName: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }, { phone: { contains: q.q } }] }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where, select: LIST_SELECT, skip: q.skip, take: q.limit,
        // nulls last so "recently active" is not buried under never-active accounts
        orderBy: [{ [q.sort]: q.sort === 'lastActiveAt' ? { sort: q.order, nulls: 'last' } : q.order }, { id: 'asc' }],
      }),
      this.prisma.user.count({ where }),
    ]);
    return new Paginated(rows, pageMeta(q, total));
  }

  async get(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: { ...LIST_SELECT, profile: { select: { bio: true, locationId: true } }, oauthAccounts: { select: { provider: true } } } });
    if (!user) throw new NotFoundException({ message: 'User not found', code: ErrorCode.NOT_FOUND });
    const [listings, activeSessions, reportsAgainst, reportsMade, actions, reviews, conversations] = await Promise.all([
      this.prisma.listing.groupBy({ by: ['status'], where: { sellerId: id, deletedAt: null }, _count: true }),
      this.prisma.userSession.count({ where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } } }),
      this.prisma.report.count({ where: { targetUserId: id } }),
      this.prisma.report.count({ where: { reporterId: id } }),
      this.prisma.moderationAction.count({ where: { targetUserId: id } }),
      this.prisma.review.aggregate({ where: { revieweeId: id, status: 'VISIBLE' }, _avg: { rating: true }, _count: true }),
      this.prisma.conversation.count({ where: { OR: [{ buyerId: id }, { sellerId: id }] } }),
    ]);
    return {
      ...user,
      stats: {
        listingsByStatus: Object.fromEntries(listings.map((l) => [l.status, l._count])),
        activeSessions, reportsAgainst, reportsMade, moderationActions: actions, conversations,
        rating: { average: reviews._avg.rating === null ? null : Math.round(reviews._avg.rating * 10) / 10, count: reviews._count },
      },
    };
  }

  /** Super admins only (enforced by the controller). Nobody changes their own role, so a super admin always remains. */
  async changeRole(actor: Actor, id: string, role: Role, reason: string, ip?: string | null) {
    if (id === actor.id) throw fail(403, ErrorCode.FORBIDDEN, 'You cannot change your own role');
    const user = await this.prisma.user.findFirst({ where: { id, deletedAt: null }, select: { id: true, role: true, status: true } });
    if (!user) throw new NotFoundException({ message: 'User not found', code: ErrorCode.NOT_FOUND });
    if (user.role === role) throw fail(409, ErrorCode.INVALID_STATE, `User already has the role ${role}`);
    if (role !== 'USER' && user.status !== 'ACTIVE') throw fail(409, ErrorCode.INVALID_STATE, 'Only active accounts can be given a staff role');
    await this.prisma.user.update({ where: { id }, data: { role } });
    await this.audit.log({ actorId: actor.id, action: 'user.role_change', targetType: 'User', targetId: id, metadata: { from: user.role, to: role, reason }, ip });
    return this.get(id);
  }

  /** Signs the user out of every device. Cannot be used on equal or higher roles (or yourself: use logout). */
  async forceLogout(actor: Actor, id: string, ip?: string | null) {
    const user = await this.prisma.user.findFirst({ where: { id, deletedAt: null }, select: { id: true, role: true } });
    if (!user) throw new NotFoundException({ message: 'User not found', code: ErrorCode.NOT_FOUND });
    if (user.id === actor.id || RANK[user.role] >= RANK[actor.role]) throw fail(403, ErrorCode.FORBIDDEN, 'You cannot sign out an account with an equal or higher role');
    const { count } = await this.prisma.userSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (count) this.events.emit('session.revoked', { userId: id, sessionId: null });
    await this.audit.log({ actorId: actor.id, action: 'user.force_logout', targetType: 'User', targetId: id, metadata: { sessions: count }, ip });
    return { revokedSessions: count };
  }
}
