import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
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
}
