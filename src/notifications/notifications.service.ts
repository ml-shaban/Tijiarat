import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Notification, NotificationPreference, NotificationType, Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { ErrorCode } from '../common/constants/error-codes';
import { DomainEvents } from '../common/events/domain-events.service';
import { Paginated } from '../common/utils/paginated';
import { pageMeta } from '../common/utils/pagination.dto';
import { PrismaService } from '../database/prisma.service';
import { NOTIFICATIONS_QUEUE } from '../queue/queues';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { NotificationInput, TYPE_CONFIG } from './notification-types';

export type DeliveryJob = {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, string>;
};

const JOB_OPTS = { attempts: 5, backoff: { type: 'exponential' as const, delay: 2000 } };

export const toDto = (n: Pick<Notification, 'id' | 'type' | 'title' | 'body' | 'data' | 'readAt' | 'createdAt'>) => ({
  id: n.id, type: n.type, title: n.title, body: n.body, data: n.data, read: !!n.readAt, readAt: n.readAt, createdAt: n.createdAt,
});

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: DomainEvents,
    @InjectQueue(NOTIFICATIONS_QUEUE) private readonly queue: Queue,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** Never throws: a notification problem must not fail the action that caused it. */
  async notify(input: NotificationInput): Promise<void> {
    return this.notifyMany([input]);
  }

  async notifyMany(inputs: NotificationInput[]): Promise<void> {
    try {
      await this.dispatch(inputs);
    } catch (err) {
      this.logger.error({ err }, 'notification dispatch failed');
    }
  }

  private async dispatch(all: NotificationInput[]): Promise<void> {
    // 1. drop duplicates inside their dedupe window (Redis NX)
    const inputs: NotificationInput[] = [];
    for (const i of all) {
      if (i.dedupeKey && !(await this.redis.set(`notif:dedupe:${i.type}:${i.dedupeKey}`, '1', 'EX', i.dedupeSeconds ?? 60, 'NX'))) continue;
      inputs.push(i);
    }
    if (!inputs.length) return;

    // 2. honour preferences
    const prefs = new Map<string, NotificationPreference>(
      (await this.prisma.notificationPreference.findMany({ where: { userId: { in: [...new Set(inputs.map((i) => i.userId))] } } })).map((p) => [p.userId, p]),
    );
    const allowed = inputs.filter((i) => !(TYPE_CONFIG[i.type].mutable && prefs.get(i.userId)?.mutedTypes.includes(i.type)));

    // 3. notification-centre rows
    const stored = allowed.filter((i) => TYPE_CONFIG[i.type].inApp);
    if (stored.length) {
      const rows = await this.prisma.notification.createManyAndReturn({
        data: stored.map((i) => ({ userId: i.userId, type: i.type, title: i.title, body: i.body, data: (i.data ?? {}) as Prisma.InputJsonValue })),
      });
      for (const r of rows) this.events.emit('notification.created', { userId: r.userId, notification: toDto(r) });
    }

    // 4. out-of-app delivery goes through the queue (retries, back-off, no request-path latency)
    const jobs = allowed.flatMap((i) => {
      const cfg = TYPE_CONFIG[i.type];
      const p = prefs.get(i.userId);
      const data: DeliveryJob = { userId: i.userId, type: i.type, title: i.title, body: i.body, data: i.data ?? {} };
      return [
        ...(cfg.push && (p?.push ?? true) ? [{ name: 'push', data, opts: JOB_OPTS }] : []),
        ...(cfg.email && (p?.email ?? true) ? [{ name: 'email', data, opts: JOB_OPTS }] : []),
      ];
    });
    if (jobs.length) await this.queue.addBulk(jobs);
  }

  // ---------------------------------------------------------------- notification centre (REST)

  async list(userId: string, q: { page: number; limit: number; skip: number }, unreadOnly: boolean) {
    const where: Prisma.NotificationWhereInput = { userId, ...(unreadOnly && { readAt: null }) };
    const [rows, total] = await Promise.all([
      this.prisma.notification.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: q.skip, take: q.limit }),
      this.prisma.notification.count({ where }),
    ]);
    return new Paginated(rows.map(toDto), pageMeta(q, total));
  }

  async unreadCount(userId: string) {
    return { unread: await this.prisma.notification.count({ where: { userId, readAt: null } }) };
  }

  async markRead(userId: string, id: string) {
    const n = await this.prisma.notification.findFirst({ where: { id, userId } });
    if (!n) throw new NotFoundException({ message: 'Notification not found', code: ErrorCode.NOT_FOUND });
    if (!n.readAt) await this.prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
    return this.unreadCount(userId);
  }

  async markAllRead(userId: string) {
    const { count } = await this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
    return { marked: count, unread: 0 };
  }

  async remove(userId: string, id: string) {
    const { count } = await this.prisma.notification.deleteMany({ where: { id, userId } });
    if (!count) throw new NotFoundException({ message: 'Notification not found', code: ErrorCode.NOT_FOUND });
  }

  async purgeOld(days: number): Promise<number> {
    return (await this.prisma.notification.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - days * 86_400_000) } } })).count;
  }
}
