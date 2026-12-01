import { Injectable } from '@nestjs/common';
import { ListingImagesService } from '../listings/listing-images.service';
import { ListingViewsService } from '../listings/listing-views.service';
import { ListingsService } from '../listings/listings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ModerationService } from '../moderation/moderation.service';
import { PrismaService } from '../database/prisma.service';
import { SearchHistoryService } from '../search/search-history.service';
import { SettingsService } from '../settings/settings.service';

const DAY_MS = 86_400_000;

/** Every periodic job, by name. BullMQ guarantees a scheduled job runs on one instance at a time, so no extra locking is needed. */
export const SCHEDULES: { name: string; every?: number; pattern?: string }[] = [
  { name: 'expire-listings', every: 10 * 60_000 },
  { name: 'flush-view-counts', every: 60_000 },
  { name: 'cleanup-orphan-uploads', pattern: '15 * * * *' },
  { name: 'purge-search-history', pattern: '30 3 * * *' },
  { name: 'purge-listing-views', pattern: '40 3 * * *' },
  { name: 'purge-notifications', pattern: '50 3 * * *' },
  { name: 'purge-sessions', pattern: '0 4 * * *' },
  { name: 'restore-suspensions', every: 10 * 60_000 },
];

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly listings: ListingsService,
    private readonly images: ListingImagesService,
    private readonly views: ListingViewsService,
    private readonly searchHistory: SearchHistoryService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly moderation: ModerationService,
    private readonly prisma: PrismaService,
  ) {}

  /** Returns a short human-readable summary (stored with the job). */
  async run(name: string): Promise<string> {
    switch (name) {
      case 'expire-listings': return `${await this.listings.expireDue()} listing(s) expired`;
      case 'flush-view-counts': return `${await this.views.flush()} view(s) applied`;
      case 'cleanup-orphan-uploads': return `${await this.images.cleanupOrphans()} orphaned upload(s) removed`;
      case 'purge-search-history': return `${await this.searchHistory.purgeOld()} old search(es) removed`;
      case 'purge-listing-views': return `${await this.views.purgeOld()} old view row(s) removed`;
      case 'purge-notifications': return `${await this.notifications.purgeOld(await this.settings.get('notifications.retentionDays'))} old notification(s) removed`;
      case 'purge-sessions': return `${await this.purgeSessions()} dead session(s) removed`;
      case 'restore-suspensions': return `${await this.moderation.restoreExpired()} suspension(s) ended`;
      default: throw new Error(`Unknown maintenance job: ${name}`);
    }
  }

  /** Expired sessions after a week; revoked ones after 30 days (kept that long so refresh-token reuse is still detected). */
  async purgeSessions(now = new Date()): Promise<number> {
    const { count } = await this.prisma.userSession.deleteMany({
      where: { OR: [{ expiresAt: { lt: new Date(now.getTime() - 7 * DAY_MS) } }, { revokedAt: { lt: new Date(now.getTime() - 30 * DAY_MS) } }] },
    });
    return count;
  }
}
