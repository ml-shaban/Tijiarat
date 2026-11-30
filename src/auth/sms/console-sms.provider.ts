import { Injectable, Logger } from '@nestjs/common';
import { maskPhone } from '../../common/utils/phone.util';
import { AppConfigService } from '../../config/app-config.service';
import { SmsProvider } from './sms.provider';

/**
 * Development-only provider: prints the message so developers can read OTPs.
 * Outside NODE_ENV=development the body is suppressed, and production refuses to boot with it.
 */
@Injectable()
export class ConsoleSmsProvider implements SmsProvider {
  private readonly logger = new Logger('ConsoleSms');
  constructor(private readonly config: AppConfigService) {}

  async send(to: string, message: string): Promise<void> {
    if (this.config.get('NODE_ENV') === 'development') {
      this.logger.log(`SMS to ${to}: ${message}`);
    } else {
      this.logger.log(`SMS to ${maskPhone(to)} suppressed (console provider)`);
    }
  }
}
