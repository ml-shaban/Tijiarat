import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import Redis from 'ioredis';
import { AppConfigService } from '../config/app-config.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { ListingImagesService } from './listing-images.service';
import { ListingsService } from './listings.service';

/**
 * Periodic maintenance. A Redis lock keeps multiple API instances from running the same task at once.
 * (These move to BullMQ repeatable jobs in Phase 5 when the queue infrastructure arrives.)
 */
@Injectable()
export class ListingTasksService {
  private readonly logger = new Logger(ListingTasksService.name);
  constructor(
    private readonly listings: ListingsService,
    private readonly images: ListingImagesService,
    private readonly config: AppConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  private async locked(name: string, ttlSeconds: number, fn: () => Promise<unknown>) {
    if (this.config.get('NODE_ENV') === 'test') return;
    if (!(await this.redis.set(`lock:task:${name}`, '1', 'EX', ttlSeconds, 'NX'))) return;
    try {
      const result = await fn();
      if (result) this.logger.log(`${name}: ${result}`);
    } catch (err) {
      this.logger.error({ err }, `${name} failed`);
    }
  }

  @Cron('*/10 * * * *')
  expire() {
    return this.locked('expire-listings', 540, async () => `${await this.listings.expireDue()} listing(s) expired`);
  }

  @Cron('15 * * * *')
  cleanup() {
    return this.locked('cleanup-orphan-uploads', 3000, async () => `${await this.images.cleanupOrphans()} orphaned upload(s) removed`);
  }
}
