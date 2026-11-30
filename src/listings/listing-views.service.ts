import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHmac } from 'crypto';
import Redis from 'ioredis';
import { runLocked } from '../common/utils/task-lock';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { SettingsService } from '../settings/settings.service';

const PENDING = 'views:pending';
const FLUSHING = 'views:flushing';
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|monitor|curl|wget/i;

export interface ViewedListing { id: string; sellerId: string; status: string }
export interface ViewerInfo { userId?: string; ip: string | null; userAgent: string | null }

/**
 * Counts listing views without touching the request path: callers do `void views.record(...)`.
 * A view is counted once per viewer per listing per window (Redis NX key), stored as a row, and the
 * listing's `viewCount` is incremented in batches by `flush()` so a popular listing is not a hot row.
 */
@Injectable()
export class ListingViewsService {
  private readonly logger = new Logger(ListingViewsService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly config: AppConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** Never throws. Resolves to true when a new view was counted. */
  async record(listing: ViewedListing, viewer: ViewerInfo): Promise<boolean> {
    try {
      if (listing.status !== 'ACTIVE' || viewer.userId === listing.sellerId) return false;
      if (viewer.userAgent && BOT.test(viewer.userAgent)) return false;
      if (!viewer.userId && !viewer.ip) return false;
      const viewerKey = viewer.userId ?? `ip:${this.hash(viewer.ip!)}`;
      const ttl = Math.max(1, Math.round((await this.settings.get('views.dedupeMinutes')) * 60));
      if (!(await this.redis.set(`view:${listing.id}:${viewerKey}`, '1', 'EX', ttl, 'NX'))) return false;
      await this.prisma.listingView.create({ data: { listingId: listing.id, viewerId: viewer.userId ?? null, viewerKey } });
      await this.redis.hincrby(PENDING, listing.id, 1);
      return true;
    } catch (err) {
      this.logger.warn({ err }, 'view not recorded');
      return false;
    }
  }

  /** Moves pending counts into listings.viewCount. Returns the number of views applied. */
  async flush(): Promise<number> {
    // A leftover FLUSHING hash means a previous run died mid-way: finish it first.
    if (!(await this.redis.exists(FLUSHING))) {
      if (!(await this.redis.exists(PENDING))) return 0;
      await this.redis.rename(PENDING, FLUSHING).catch(() => undefined);
    }
    let applied = 0;
    for (const [listingId, raw] of Object.entries(await this.redis.hgetall(FLUSHING))) {
      const n = Number(raw);
      if (Number.isInteger(n) && n > 0) {
        await this.prisma.listing.updateMany({ where: { id: listingId }, data: { viewCount: { increment: n } } });
        applied += n;
      }
      await this.redis.hdel(FLUSHING, listingId);
    }
    return applied;
  }

  async purgeOld(): Promise<number> {
    const days = await this.settings.get('views.retentionDays');
    return (await this.prisma.listingView.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - days * 86_400_000) } } })).count;
  }

  private hash(ip: string) {
    return createHmac('sha256', this.config.get('OTP_PEPPER')).update(ip).digest('hex').slice(0, 32);
  }

  @Cron('* * * * *')
  flushTask() {
    return runLocked(this.redis, this.logger, this.config.get('NODE_ENV'), 'flush-view-counts', 50, async () => {
      const n = await this.flush();
      return n ? `${n} view(s) applied` : null;
    });
  }

  @Cron('45 3 * * *')
  purgeTask() {
    return runLocked(this.redis, this.logger, this.config.get('NODE_ENV'), 'purge-listing-views', 3000, async () => `${await this.purgeOld()} old view row(s) removed`);
  }
}
