import { HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { ModerationActionType, NoteTargetType, Prisma, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ErrorCode } from '../common/constants/error-codes';
import { DomainEvents } from '../common/events/domain-events.service';
import { RANK } from '../common/guards/roles.guard';
import { Paginated } from '../common/utils/paginated';
import { pageMeta } from '../common/utils/pagination.dto';
import { PrismaService } from '../database/prisma.service';

const DAY_MS = 86_400_000;
const fail = (status: number, code: ErrorCode, message: string) => new HttpException({ message, code, details: [] }, status);

export interface Actor { id: string; role: Role }
export interface ActionContext { reportId?: string; ip?: string | null }

/** Enforcement against user accounts (warn / suspend / ban / restore) plus the internal notes and action history. */
@Injectable()
export class ModerationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: DomainEvents,
  ) {}

  async warn(actor: Actor, userId: string, reason: string, ctx: ActionContext = {}) {
    await this.target(actor, userId);
    const action = await this.record(actor, ctx, { type: 'WARN', targetUserId: userId, reason });
    this.events.emit('user.warned', { userId, reason });
    return action;
  }

  async suspend(actor: Actor, userId: string, reason: string, days: number | undefined, ctx: ActionContext = {}) {
    const user = await this.target(actor, userId);
    if (user.status === 'BANNED') throw fail(409, ErrorCode.INVALID_STATE, 'This account is already banned');
    const until = days ? new Date(Date.now() + days * DAY_MS) : null;
    await this.prisma.user.update({ where: { id: userId }, data: { status: 'SUSPENDED', suspendedUntil: until } });
    const action = await this.record(actor, ctx, { type: 'SUSPEND', targetUserId: userId, reason, expiresAt: until }, { days: days ?? null });
    this.events.emit('user.suspended', { userId, reason, until });
    return action;
  }

  /** Bans and signs the user out everywhere. Their listings vanish through the normal visibility rules. */
  async ban(actor: Actor, userId: string, reason: string, ctx: ActionContext = {}) {
    const user = await this.target(actor, userId);
    if (user.status === 'BANNED') throw fail(409, ErrorCode.INVALID_STATE, 'This account is already banned');
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { status: 'BANNED', suspendedUntil: null } }),
      this.prisma.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    this.events.emit('session.revoked', { userId, sessionId: null });
    return this.record(actor, ctx, { type: 'BAN', targetUserId: userId, reason });
  }

  /** Lifts a suspension or ban. */
  async restore(actor: Actor, userId: string, reason: string, ctx: ActionContext = {}) {
    const user = await this.target(actor, userId);
    if (user.status !== 'SUSPENDED' && user.status !== 'BANNED') throw fail(409, ErrorCode.INVALID_STATE, 'This account is not suspended or banned');
    await this.prisma.user.update({ where: { id: userId }, data: { status: 'ACTIVE', suspendedUntil: null } });
    return this.record(actor, ctx, { type: 'RESTORE', targetUserId: userId, reason }, { previousStatus: user.status });
  }

  /** Background job: timed suspensions end by themselves. */
  async restoreExpired(now = new Date()): Promise<number> {
    const due = await this.prisma.user.findMany({ where: { status: 'SUSPENDED', suspendedUntil: { lte: now } }, select: { id: true }, take: 500 });
    let n = 0;
    for (const u of due) {
      // Conditional update: skip if an admin changed the account since we looked.
      const { count } = await this.prisma.user.updateMany({ where: { id: u.id, status: 'SUSPENDED', suspendedUntil: { lte: now } }, data: { status: 'ACTIVE', suspendedUntil: null } });
      if (count) {
        n++;
        await this.prisma.moderationAction.create({ data: { type: 'RESTORE', targetUserId: u.id, reason: 'Suspension period ended' } });
      }
    }
    return n;
  }

  /** Public so other modules (reports, reviews) write the same history rows. */
  async record(
    actor: Actor, ctx: ActionContext,
    data: { type: ModerationActionType; reason: string; targetUserId?: string | null; listingId?: string; reviewId?: string; expiresAt?: Date | null },
    extra: Record<string, unknown> = {},
  ) {
    const row = await this.prisma.moderationAction.create({ data: { ...data, actorId: actor.id, reportId: ctx.reportId } });
    await this.audit.log({
      actorId: actor.id, action: `moderation.${data.type.toLowerCase()}`, targetType: 'User', targetId: data.targetUserId ?? data.listingId ?? data.reviewId,
      metadata: { reason: data.reason, reportId: ctx.reportId ?? null, listingId: data.listingId ?? null, reviewId: data.reviewId ?? null, ...extra } as Prisma.InputJsonValue, ip: ctx.ip,
    });
    return row;
  }

  // ------------------------------------------------------------------ history & notes

  async history(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, fullName: true, email: true, phone: true, status: true, role: true, suspendedUntil: true, createdAt: true } });
    if (!user) throw new NotFoundException({ message: 'User not found', code: ErrorCode.NOT_FOUND });
    const [actions, reportsAgainst, reportsMade, notes] = await Promise.all([
      this.prisma.moderationAction.findMany({ where: { targetUserId: userId }, orderBy: { createdAt: 'desc' }, take: 100, include: { actor: { select: { id: true, fullName: true } } } }),
      this.prisma.report.groupBy({ by: ['status'], where: { targetUserId: userId }, _count: true }),
      this.prisma.report.count({ where: { reporterId: userId } }),
      this.notes('USER', userId),
    ]);
    return { user, actions, reportsAgainst: Object.fromEntries(reportsAgainst.map((r) => [r.status, r._count])), reportsMade, notes };
  }

  async actions(q: { page: number; limit: number; skip: number; type?: ModerationActionType; targetUserId?: string }) {
    const where: Prisma.ModerationActionWhereInput = { type: q.type, targetUserId: q.targetUserId };
    const [rows, total] = await Promise.all([
      this.prisma.moderationAction.findMany({ where, orderBy: { createdAt: 'desc' }, skip: q.skip, take: q.limit, include: { actor: { select: { id: true, fullName: true } }, targetUser: { select: { id: true, fullName: true } } } }),
      this.prisma.moderationAction.count({ where }),
    ]);
    return new Paginated(rows, pageMeta(q, total));
  }

  async addNote(actor: Actor, targetType: NoteTargetType, targetId: string, body: string, ip?: string | null) {
    await this.assertNoteTarget(targetType, targetId);
    const note = await this.prisma.moderationNote.create({ data: { authorId: actor.id, targetType, targetId, body } });
    await this.audit.log({ actorId: actor.id, action: 'moderation.note', targetType, targetId, ip });
    return note;
  }

  async notes(targetType: NoteTargetType, targetId: string) {
    const rows = await this.prisma.moderationNote.findMany({ where: { targetType, targetId }, orderBy: { createdAt: 'asc' }, take: 200 });
    const authors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.authorId).filter(Boolean) as string[])] } }, select: { id: true, fullName: true } });
    const byId = new Map(authors.map((a) => [a.id, a.fullName]));
    return rows.map((r) => ({ ...r, authorName: r.authorId ? (byId.get(r.authorId) ?? null) : null }));
  }

  // ------------------------------------------------------------------ internals

  private async assertNoteTarget(type: NoteTargetType, id: string) {
    const found = type === 'USER' ? await this.prisma.user.count({ where: { id } })
      : type === 'LISTING' ? await this.prisma.listing.count({ where: { id } })
      : await this.prisma.report.count({ where: { id } });
    if (!found) throw new NotFoundException({ message: `${type.toLowerCase()} not found`, code: ErrorCode.NOT_FOUND });
  }

  /** The user must exist and be outranked by the actor (nobody moderates themselves, a peer or a superior). */
  private async target(actor: Actor, userId: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: { id: true, role: true, status: true } });
    if (!user) throw new NotFoundException({ message: 'User not found', code: ErrorCode.NOT_FOUND });
    if (user.id === actor.id) throw fail(403, ErrorCode.FORBIDDEN, 'You cannot take moderation action against yourself');
    if (RANK[user.role] >= RANK[actor.role]) throw fail(403, ErrorCode.FORBIDDEN, 'You cannot take moderation action against an account with an equal or higher role');
    return user;
  }
}
