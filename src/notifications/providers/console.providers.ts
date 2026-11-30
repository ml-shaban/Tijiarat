import { Injectable, Logger } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { EmailMessage, EmailProvider } from './email.provider';
import { PushMessage, PushProvider, PushResult } from './push.provider';

/** Development-only: logs instead of sending. Production refuses to boot with it. */
@Injectable()
export class ConsolePushProvider implements PushProvider {
  private readonly logger = new Logger('ConsolePush');
  constructor(private readonly config: AppConfigService) {}
  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    if (this.config.get('NODE_ENV') === 'development') this.logger.log(`push to ${tokens.length} device(s): ${message.title} - ${message.body}`);
    return { invalidTokens: [] };
  }
}

@Injectable()
export class ConsoleEmailProvider implements EmailProvider {
  private readonly logger = new Logger('ConsoleEmail');
  constructor(private readonly config: AppConfigService) {}
  async send(message: EmailMessage): Promise<void> {
    if (this.config.get('NODE_ENV') === 'development') this.logger.log(`email to ${message.to}: ${message.subject}`);
  }
}
