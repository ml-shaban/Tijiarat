import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Paginated } from '../common/utils/paginated';
import { pageMeta } from '../common/utils/pagination.dto';
import { PrismaService } from '../database/prisma.service';

export interface AuditEntry {
  actorId: string;
  action: string; // e.g. "category.create"
  targetType: string;
  targetId?: string;
  metadata?: Prisma.InputJsonValue;
  ip?: string | null;
}

/** Append-only trail of privileged actions. Failures are logged loudly and never swallowed silently. */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.adminAuditLog.create({
        data: { ...entry, ip: entry.ip ?? undefined, metadata: entry.metadata ?? undefined },
      });
    } catch (err) {
      this.logger.error({ err, entry }, 'Failed to write audit log');
      throw err;
    }
  }

  async search(q: { page: number; limit: number; skip: number; actorId?: string; action?: string; targetType?: string; targetId?: string; from?: Date; to?: Date }) {
    const where: Prisma.AdminAuditLogWhereInput = {
      actorId: q.actorId, targetType: q.targetType, targetId: q.targetId,
      action: q.action?.endsWith('.*') ? { startsWith: q.action.slice(0, -1) } : q.action,
      createdAt: q.from || q.to ? { gte: q.from, lte: q.to } : undefined,
    };
    const [rows, total] = await Promise.all([
      this.prisma.adminAuditLog.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: q.skip, take: q.limit, include: { actor: { select: { id: true, fullName: true, role: true } } } }),
      this.prisma.adminAuditLog.count({ where }),
    ]);
    return new Paginated(rows, pageMeta(q, total));
  }
}
