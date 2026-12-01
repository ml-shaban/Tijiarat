import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { ListingsModule } from '../listings/listings.module';
import { ModerationModule } from '../moderation/moderation.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SearchModule } from '../search/search.module';
import { MaintenanceProcessor, MaintenanceScheduler } from './maintenance.processor';
import { MaintenanceService } from './maintenance.service';
import { MAINTENANCE_QUEUE, redisConnection } from './queues';

/** BullMQ wiring (root connection + the maintenance queue). Feature queues are registered by their own modules. */
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        connection: redisConnection(config.get('REDIS_URL')),
        defaultJobOptions: { removeOnComplete: { count: 500 }, removeOnFail: { count: 2000 } },
      }),
    }),
    BullModule.registerQueue({ name: MAINTENANCE_QUEUE }),
    ListingsModule,
    SearchModule,
    NotificationsModule,
    ModerationModule,
  ],
  providers: [MaintenanceService, MaintenanceProcessor, MaintenanceScheduler],
  exports: [MaintenanceService],
})
export class QueueModule {}
