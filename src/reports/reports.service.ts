import { HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ReportTargetType, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ErrorCode } from '../common/constants/error-codes';
import { DomainEvents } from '../common/events/domain-events.service';
import { RANK } from '../common/guards/roles.guard';
import { Paginated } from '../common/utils/paginated';
import { pageMeta } from '../common/utils/pagination.dto';
import { PrismaService } from '../database/prisma.service';
import { ListingsService } from '../listings/listings.service';
import { ModerationService } from '../moderation/moderation.service';
import { ReviewsService } from '../reviews/reviews.service';
import { SettingsService } from '../settings/settings.service';
import { AdminReportsQueryDto, CreateReportDto, ResolveReportDto } from './dto/report.dto';

const DAY_MS = 86_400_000;
const fail = (status: number, code: ErrorCode, message: string) => new HttpException({ message, code, details: [] }, status);
const gone = (what: string) => new NotFoundException({ message: `${what} not found`, code: ErrorCode.NOT_FOUND });

interface Evidence { targetUserId: string | null; snapshot: Prisma.InputJsonObject }
type Actor = { id: string; role: Role };

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly events: DomainEvents,
    private readonly audit: AuditService,
    private readonly moderation: ModerationService,
    private readonly listings: ListingsService,
    private readonly reviews: ReviewsService,
  ) {}

  // ------------------------------------------------------------------ users

  async create(reporterId: string, dto: CreateReportDto) {
    const today = await this.prisma.report.count({ where: { reporterId, createdAt: { gte: new Date(Date.now() - DAY_MS) } } });
    if (today >= (await this.settings.get('reports.maxPerDay'))) throw fail(429, ErrorCode.RATE_LIMITED, 'You have sent too many reports today');
    const ev = await this.evidence(reporterId, dto.targetType, dto.targetId);
    try {
      const r = await this.prisma.report.create({
        data: { reporterId, targetType: dto.targetType, targetId: dto.targetId, targetUserId: ev.targetUserId, reason: dto.reason, details: dto.details, snapshot: ev.snapshot },
      });
      return this.mine(r);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw fail(409, ErrorCode.CONFLICT, 'You have already reported this and it is still being reviewed');
      throw e;
    }
  }

  async myReports(userId: string, q: { page: number; limit: number; skip: number }) {
    const where = { reporterId: userId };
    const [rows, total] = await Promise.all([
      this.prisma.report.findMany({ where, orderBy: { createdAt: 'desc' }, skip: q.skip, take: q.limit }),
      this.prisma.report.count({ where }),
    ]);
    return new Paginated(rows.map((r) => this.mine(r)), pageMeta(q, total));
  }

  /** What a reporter sees: no evidence, staff names or internal resolution text. */
  private mine(r: { id: string; targetType: ReportTargetType; targetId: string; reason: string; details: string | null; status: string; createdAt: Date; resolvedAt: Date | null }) {
    return { id: r.id, targetType: r.targetType, targetId: r.targetId, reason: r.reason, details: r.details, status: r.status, createdAt: r.createdAt, resolvedAt: r.resolvedAt };
  }

  // ------------------------------------------------------------------ staff

  async adminList(q: AdminReportsQueryDto) {
    const where: Prisma.ReportWhereInput = { status: q.status, targetType: q.targetType, reason: q.reason, targetUserId: q.targetUserId, assigneeId: q.assigneeId };
    const open = !q.status || q.status === 'OPEN' || q.status === 'IN_REVIEW';
    const [rows, total] = await Promise.all([
      // Work queue: oldest first; archive views: newest first.
      this.prisma.report.findMany({
        where, orderBy: [{ createdAt: open ? 'asc' : 'desc' }, { id: 'asc' }], skip: q.skip, take: q.limit,
        include: { reporter: { select: { id: true, fullName: true } }, targetUser: { select: { id: true, fullName: true, status: true } } },
      }),
      this.prisma.report.count({ where }),
    ]);
    return new Paginated(rows, pageMeta(q, total));
  }

  async stats() {
    const [byStatus, openByType] = await Promise.all([
      this.prisma.report.groupBy({ by: ['status'], _count: true }),
      this.prisma.report.groupBy({ by: ['targetType'], where: { status: { in: ['OPEN', 'IN_REVIEW'] } }, _count: true }),
    ]);
    return { byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count])), openByType: Object.fromEntries(openByType.map((r) => [r.targetType, r._count])) };
  }

  async adminGet(id: string) {
    const r = await this.prisma.report.findUnique({
      where: { id },
      include: {
        reporter: { select: { id: true, fullName: true, status: true } },
        targetUser: { select: { id: true, fullName: true, status: true, role: true } },
        actions: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!r) throw gone('Report');
    const [notes, otherReportsAboutTarget] = await Promise.all([
      this.moderation.notes('REPORT', id),
      this.prisma.report.count({ where: { targetType: r.targetType, targetId: r.targetId, id: { not: id } } }),
    ]);
    return { ...r, notes, otherReportsAboutTarget };
  }

  /** Claim a report: moves it to IN_REVIEW. Claiming someone else's open report is refused unless you outrank them. */
  async assign(id: string, actor: Actor, ip?: string | null) {
    const r = await this.prisma.report.findUnique({ where: { id }, select: { status: true, assigneeId: true } });
    if (!r) throw gone('Report');
    if (r.status === 'RESOLVED' || r.status === 'DISMISSED') throw fail(409, ErrorCode.INVALID_STATE, 'This report is already closed');
    if (r.assigneeId && r.assigneeId !== actor.id) {
      const holder = await this.prisma.user.findUnique({ where: { id: r.assigneeId }, select: { role: true } });
      if (holder && RANK[holder.role] >= RANK[actor.role]) throw fail(409, ErrorCode.CONFLICT, 'This report is already assigned to someone else');
    }
    // Conditional update so two moderators clicking at once cannot both win.
    const { count } = await this.prisma.report.updateMany({ where: { id, status: { in: ['OPEN', 'IN_REVIEW'] } }, data: { status: 'IN_REVIEW', assigneeId: actor.id } });
    if (!count) throw fail(409, ErrorCode.INVALID_STATE, 'This report is already closed');
    await this.audit.log({ actorId: actor.id, action: 'report.assign', targetType: 'Report', targetId: id, ip });
    return this.adminGet(id);
  }

  /** Close a report, optionally enforcing in the same step. Enforcement runs first: a refused action leaves the report open. */
  async resolve(id: string, actor: Actor, dto: ResolveReportDto, ip?: string | null) {
    const r = await this.prisma.report.findUnique({ where: { id } });
    if (!r) throw gone('Report');
    if (r.status === 'RESOLVED' || r.status === 'DISMISSED') throw fail(409, ErrorCode.INVALID_STATE, 'This report is already closed');
    if (r.status === 'IN_REVIEW' && r.assigneeId && r.assigneeId !== actor.id && RANK[actor.role] < RANK.ADMIN) {
      throw fail(409, ErrorCode.CONFLICT, 'This report is being handled by another moderator');
    }
    const ctx = { reportId: id, ip };
    const needsUser = ['WARN_USER', 'SUSPEND_USER', 'BAN_USER'].includes(dto.action);
    if (needsUser && !r.targetUserId) throw fail(400, ErrorCode.BAD_REQUEST, 'This report has no user to act against');
    if (dto.action === 'REMOVE_LISTING' && r.targetType !== 'LISTING') throw fail(400, ErrorCode.BAD_REQUEST, 'REMOVE_LISTING only applies to listing reports');
    if (dto.action === 'HIDE_REVIEW' && r.targetType !== 'REVIEW') throw fail(400, ErrorCode.BAD_REQUEST, 'HIDE_REVIEW only applies to review reports');
    if (dto.action === 'BAN_USER' && RANK[actor.role] < RANK.ADMIN) throw fail(403, ErrorCode.FORBIDDEN, 'Only admins can ban users');

    switch (dto.action) {
      case 'NO_ACTION': break;
      case 'REMOVE_LISTING': {
        const listing = await this.prisma.listing.findUnique({ where: { id: r.targetId }, select: { status: true } });
        // Already removed by someone else is fine: the goal is met.
        if (listing && listing.status !== 'REMOVED') {
          await this.listings.adminRemove(r.targetId, dto.resolution, actor, ip);
          await this.moderation.record(actor, ctx, { type: 'REMOVE_LISTING', listingId: r.targetId, targetUserId: r.targetUserId, reason: dto.resolution });
        }
        break;
      }
      case 'HIDE_REVIEW': {
        const review = await this.prisma.review.findUnique({ where: { id: r.targetId }, select: { status: true } });
        if (review && review.status !== 'HIDDEN') await this.reviews.hide(actor, r.targetId, dto.resolution, ctx);
        break;
      }
      case 'WARN_USER': await this.moderation.warn(actor, r.targetUserId!, dto.resolution, ctx); break;
      case 'SUSPEND_USER': await this.moderation.suspend(actor, r.targetUserId!, dto.resolution, dto.suspendDays, ctx); break;
      case 'BAN_USER': await this.moderation.ban(actor, r.targetUserId!, dto.resolution, ctx); break;
    }

    const status = dto.action === 'NO_ACTION' ? 'DISMISSED' : 'RESOLVED';
    // Only the first closer wins if two staff resolve simultaneously.
    const { count } = await this.prisma.report.updateMany({
      where: { id, status: { in: ['OPEN', 'IN_REVIEW'] } },
      data: { status, resolution: dto.resolution, resolvedById: actor.id, resolvedAt: new Date(), assigneeId: r.assigneeId ?? actor.id },
    });
    if (!count) throw fail(409, ErrorCode.INVALID_STATE, 'This report was closed by someone else in the meantime');
    await this.audit.log({ actorId: actor.id, action: `report.${status.toLowerCase()}`, targetType: 'Report', targetId: id, metadata: { action: dto.action, resolution: dto.resolution }, ip });
    this.events.emit('report.resolved', { reportId: id, reporterId: r.reporterId, status });
    return this.adminGet(id);
  }

  // ------------------------------------------------------------------ evidence

  /** Validates the target is reportable by this user and freezes what the moderators need to see. */
  private async evidence(reporterId: string, type: ReportTargetType, id: string): Promise<Evidence> {
    switch (type) {
      case 'LISTING': {
        const l = await this.prisma.listing.findFirst({ where: { id, deletedAt: null, status: { in: ['ACTIVE', 'SOLD', 'EXPIRED'] } }, select: { sellerId: true, title: true, description: true, price: true, currency: true, status: true } });
        if (!l) throw gone('Listing');
        if (l.sellerId === reporterId) throw fail(400, ErrorCode.BAD_REQUEST, 'You cannot report your own listing');
        return { targetUserId: l.sellerId, snapshot: { title: l.title, description: l.description, price: Number(l.price), currency: l.currency, status: l.status } };
      }
      case 'USER': {
        const u = await this.prisma.user.findFirst({ where: { id, deletedAt: null }, select: { id: true, fullName: true } });
        if (!u) throw gone('User');
        if (u.id === reporterId) throw fail(400, ErrorCode.BAD_REQUEST, 'You cannot report yourself');
        return { targetUserId: u.id, snapshot: { fullName: u.fullName } };
      }
      case 'CONVERSATION': {
        // Only a participant may report a chat (otherwise 404, as everywhere else); staff then see the last messages as evidence.
        const c = await this.prisma.conversation.findFirst({ where: { id, OR: [{ buyerId: reporterId }, { sellerId: reporterId }] }, select: { id: true, listingId: true, buyerId: true, sellerId: true } });
        if (!c) throw gone('Conversation');
        const take = await this.settings.get('reports.chatSnapshotMessages');
        const msgs = await this.prisma.message.findMany({ where: { conversationId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: { id: true, senderId: true, body: true, createdAt: true } });
        return {
          targetUserId: c.buyerId === reporterId ? c.sellerId : c.buyerId,
          snapshot: { listingId: c.listingId, buyerId: c.buyerId, sellerId: c.sellerId, messages: msgs.reverse().map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })) },
        };
      }
      case 'REVIEW': {
        const r = await this.prisma.review.findFirst({ where: { id, status: 'VISIBLE' }, select: { reviewerId: true, revieweeId: true, rating: true, comment: true, reply: true, listingId: true } });
        if (!r) throw gone('Review');
        if (r.reviewerId === reporterId) throw fail(400, ErrorCode.BAD_REQUEST, 'You cannot report your own review');
        return { targetUserId: r.reviewerId, snapshot: { rating: r.rating, comment: r.comment, reply: r.reply, listingId: r.listingId, revieweeId: r.revieweeId } };
      }
    }
  }
}
