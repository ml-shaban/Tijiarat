import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { SmsProvider } from './sms.provider';

/** Amazon SNS transactional SMS. Credentials come from the default AWS chain. Errors propagate: a failed OTP send must fail the request. */
@Injectable()
export class SnsSmsProvider implements SmsProvider {
  private readonly senderId?: string;

  constructor(config: AppConfigService, private readonly client: Pick<SNSClient, 'send'> = new SNSClient({ region: config.get('AWS_REGION') })) {
    this.senderId = config.get('SMS_SENDER_ID');
  }

  async send(to: string, message: string): Promise<void> {
    await this.client.send(new PublishCommand({
      PhoneNumber: to,
      Message: message,
      MessageAttributes: {
        'AWS.SNS.SMS.SMSType': { DataType: 'String', StringValue: 'Transactional' },
        ...(this.senderId && { 'AWS.SNS.SMS.SenderID': { DataType: 'String', StringValue: this.senderId } }),
      },
    }));
  }
}
