import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { EmailMessage, EmailProvider } from './email.provider';

/** Amazon SES (v2). Credentials come from the default AWS chain (the ECS task role in production). Errors propagate so the job retries. */
@Injectable()
export class SesEmailProvider implements EmailProvider {
  private readonly from: string;
  private readonly configurationSet?: string;

  constructor(config: AppConfigService, private readonly client: Pick<SESv2Client, 'send'> = new SESv2Client({ region: config.get('AWS_REGION') })) {
    this.from = config.get('EMAIL_FROM');
    this.configurationSet = config.get('SES_CONFIGURATION_SET');
  }

  async send(m: EmailMessage): Promise<void> {
    await this.client.send(new SendEmailCommand({
      FromEmailAddress: this.from,
      Destination: { ToAddresses: [m.to] },
      ConfigurationSetName: this.configurationSet,
      Content: { Simple: { Subject: { Data: m.subject, Charset: 'UTF-8' }, Body: { Text: { Data: m.text, Charset: 'UTF-8' }, Html: { Data: m.html, Charset: 'UTF-8' } } } },
    }));
  }
}
