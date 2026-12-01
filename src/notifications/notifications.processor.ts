import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';
import { NOTIFICATIONS_QUEUE } from '../queue/queues';
import { RealtimeService } from '../realtime/realtime.service';
import { DeliveryJob } from './notifications.service';
import { EMAIL_PROVIDER, EmailProvider } from './providers/email.provider';
import { PUSH_PROVIDER, PushProvider } from './providers/push.provider';

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Delivers notifications outside the app. Failures throw, so BullMQ retries with exponential back-off. */
@Processor(NOTIFICATIONS_QUEUE, { concurrency: 5 })
export class NotificationsProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationsProcessor.name);

  /** Without a listener, BullMQ's EventEmitter turns a Redis hiccup (or the connection closing at shutdown) into an unhandled error that can crash the process. */
  @OnWorkerEvent('error')
  onError(err: Error) {
    this.logger.warn(`worker error: ${err.message}`);
  }
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly config: AppConfigService,
    @Inject(PUSH_PROVIDER) private readonly push: PushProvider,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
  ) {
    super();
  }

  async process(job: Job<DeliveryJob>): Promise<string> {
    switch (job.name) {
      case 'push': return this.sendPush(job.data);
      case 'email': return this.sendEmail(job.data);
      default: throw new Error(`Unknown notification job: ${job.name}`);
    }
  }

  private async sendPush(n: DeliveryJob): Promise<string> {
    // A user who is looking at the app already got the message over the socket.
    if (n.type === 'NEW_MESSAGE' && (await this.realtime.isOnline(n.userId))) return 'skipped: user online';
    const devices = await this.prisma.deviceToken.findMany({ where: { userId: n.userId }, select: { token: true } });
    if (!devices.length) return 'skipped: no devices';
    const { invalidTokens } = await this.push.send(devices.map((d) => d.token), { title: n.title, body: n.body, data: { ...n.data, type: n.type } });
    if (invalidTokens.length) {
      await this.prisma.deviceToken.deleteMany({ where: { userId: n.userId, token: { in: invalidTokens } } });
      this.logger.log(`removed ${invalidTokens.length} dead device token(s)`);
    }
    return `sent to ${devices.length - invalidTokens.length} device(s)`;
  }

  private async sendEmail(n: DeliveryJob): Promise<string> {
    const u = await this.prisma.user.findUnique({ where: { id: n.userId }, select: { email: true, emailVerifiedAt: true, status: true, deletedAt: true } });
    // Only verified addresses: a typo'd or hostile address must never receive our mail.
    if (!u?.email || !u.emailVerifiedAt || u.deletedAt || u.status === 'BANNED' || u.status === 'DEACTIVATED') return 'skipped: no verified email';
    await this.email.send({
      to: u.email, subject: n.title, text: `${n.title}\n\n${n.body}\n`,
      html: `<h2>${escapeHtml(n.title)}</h2><p>${escapeHtml(n.body)}</p>`,
    });
    return 'emailed';
  }
}
