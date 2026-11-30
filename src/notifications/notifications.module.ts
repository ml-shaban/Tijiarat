import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { NOTIFICATIONS_QUEUE } from '../queue/queues';
import { RealtimeModule } from '../realtime/realtime.module';
import { DevicesService } from './devices.service';
import { NotificationsListener } from './notifications.listener';
import { DevicesController, NotificationsController } from './notifications.controller';
import { NotificationsProcessor } from './notifications.processor';
import { NotificationsService } from './notifications.service';
import { PreferencesService } from './preferences.service';
import { ConsoleEmailProvider, ConsolePushProvider } from './providers/console.providers';
import { EMAIL_PROVIDER } from './providers/email.provider';
import { PUSH_PROVIDER } from './providers/push.provider';

@Module({
  imports: [BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE }), RealtimeModule],
  controllers: [NotificationsController, DevicesController],
  providers: [
    NotificationsService, DevicesService, PreferencesService, NotificationsListener, NotificationsProcessor,
    ConsolePushProvider, ConsoleEmailProvider,
    // Real adapters (FCM/APNs, SES/SMTP) are selected here by PUSH_PROVIDER / EMAIL_PROVIDER.
    { provide: PUSH_PROVIDER, useExisting: ConsolePushProvider },
    { provide: EMAIL_PROVIDER, useExisting: ConsoleEmailProvider },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
