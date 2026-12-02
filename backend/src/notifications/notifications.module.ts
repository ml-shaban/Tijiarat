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
import { ConsoleEmailProvider, ConsolePushProvider, DisabledPushProvider } from './providers/console.providers';
import { AppConfigService } from '../config/app-config.service';
import { FcmPushProvider } from './providers/fcm-push.provider';
import { SesEmailProvider } from './providers/ses-email.provider';
import { EMAIL_PROVIDER } from './providers/email.provider';
import { PUSH_PROVIDER } from './providers/push.provider';

@Module({
  imports: [BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE }), RealtimeModule],
  controllers: [NotificationsController, DevicesController],
  providers: [
    NotificationsService, DevicesService, PreferencesService, NotificationsListener, NotificationsProcessor,
    ConsolePushProvider, ConsoleEmailProvider,
    // Selected by PUSH_PROVIDER / EMAIL_PROVIDER.
    { provide: PUSH_PROVIDER, inject: [AppConfigService, ConsolePushProvider], useFactory: (c: AppConfigService, dev: ConsolePushProvider) => (c.get('PUSH_PROVIDER') === 'fcm' ? new FcmPushProvider(c) : c.get('PUSH_PROVIDER') === 'disabled' ? new DisabledPushProvider() : dev) },
    { provide: EMAIL_PROVIDER, inject: [AppConfigService, ConsoleEmailProvider], useFactory: (c: AppConfigService, dev: ConsoleEmailProvider) => (c.get('EMAIL_PROVIDER') === 'ses' ? new SesEmailProvider(c) : dev) },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
