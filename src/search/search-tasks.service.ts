import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import Redis from 'ioredis';
import { runLocked } from '../common/utils/task-lock';
import { AppConfigService } from '../config/app-config.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { SearchHistoryService } from './search-history.service';

@Injectable()
export class SearchTasksService {
  private readonly logger = new Logger(SearchTasksService.name);
  constructor(
    private readonly history: SearchHistoryService,
    private readonly config: AppConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  @Cron('30 3 * * *')
  purgeHistory() {
    return runLocked(this.redis, this.logger, this.config.get('NODE_ENV'), 'purge-search-history', 3000, async () => `${await this.history.purgeOld()} old search(es) removed`);
  }
}
