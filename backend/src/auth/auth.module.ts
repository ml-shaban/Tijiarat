import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AppConfigService } from '../config/app-config.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthenticatorService } from './authenticator.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { OtpService } from './otp.service';
import { PasswordService } from './password.service';
import { ConsoleSmsProvider } from './sms/console-sms.provider';
import { SnsSmsProvider } from './sms/sns-sms.provider';
import { SMS_PROVIDER } from './sms/sms.provider';
import { TokenService } from './token.service';

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        secret: config.get('JWT_ACCESS_SECRET'),
        signOptions: { algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokenService,
    OtpService,
    PasswordService,
    AuthenticatorService,
    JwtAuthGuard,
    ConsoleSmsProvider,
    {
      provide: SMS_PROVIDER,
      inject: [AppConfigService, ConsoleSmsProvider],
      // Selected by SMS_PROVIDER. Another gateway (Jazz, Telenor, ...) = one more class + one more case here.
      useFactory: (config: AppConfigService, consoleProvider: ConsoleSmsProvider) => (config.get('SMS_PROVIDER') === 'sns' ? new SnsSmsProvider(config) : consoleProvider),
    },
  ],
  exports: [AuthenticatorService, PasswordService, TokenService, JwtAuthGuard],
})
export class AuthModule {}
