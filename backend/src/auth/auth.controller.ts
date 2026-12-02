import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthUser, Client, ClientMeta, CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { AuthService } from './auth.service';
import { ConfirmPhoneDto, LoginDto, RefreshDto, RegisterDto, SendOtpDto, VerifyOtpDto } from './dto/auth.dto';

// Stricter per-IP limit than the global default (read at load time; configurable via env).
const AUTH_THROTTLE = { default: { limit: Number(process.env.AUTH_THROTTLE_LIMIT ?? 10), ttl: 60_000 } };
// Refresh carries an unguessable token and runs every 15 minutes per user; mobile carriers put many users behind one IP.
const REFRESH_THROTTLE = { default: { limit: Number(process.env.REFRESH_THROTTLE_LIMIT ?? 60), ttl: 60_000 } };

@ApiTags('Auth')
@Throttle(AUTH_THROTTLE)
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Register with email and/or Pakistani phone. Sends a phone verification OTP when a phone is given.' })
  @ResponseMessage('Registration successful')
  register(@Body() dto: RegisterDto, @Client() c: ClientMeta) {
    return this.auth.register(dto, { ...c, deviceName: dto.deviceName });
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Login with email or phone + password' })
  @ResponseMessage('Login successful')
  login(@Body() dto: LoginDto, @Client() c: ClientMeta) {
    return this.auth.login(dto, { ...c, deviceName: dto.deviceName });
  }

  @Public()
  @Post('send-otp')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send a login OTP by SMS (same response whether or not the account exists)' })
  @ResponseMessage('If the number is registered, a code has been sent')
  sendOtp(@Body() dto: SendOtpDto) {
    return this.auth.sendLoginOtp(dto.phone);
  }

  @Public()
  @Post('verify-otp')
  @HttpCode(200)
  @ApiOperation({ summary: 'Verify a login OTP and receive tokens' })
  @ResponseMessage('Login successful')
  verifyOtp(@Body() dto: VerifyOtpDto, @Client() c: ClientMeta) {
    return this.auth.verifyLoginOtp(dto.phone, dto.otp, { ...c, deviceName: dto.deviceName });
  }

  @Public()
  @Throttle(REFRESH_THROTTLE)
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ summary: 'Rotate the refresh token and get a new access token' })
  @ResponseMessage('Token refreshed')
  refresh(@Body() dto: RefreshDto, @Client() c: ClientMeta) {
    return this.auth.refresh(dto.refreshToken, c);
  }

  @ApiBearerAuth()
  @Post('logout')
  @HttpCode(200)
  @ApiOperation({ summary: 'Log out the current session' })
  @ResponseMessage('Logged out')
  async logout(@CurrentUser() u: AuthUser) {
    await this.auth.logout(u.id, u.sessionId);
  }

  @ApiBearerAuth()
  @Post('logout-all')
  @HttpCode(200)
  @ApiOperation({ summary: 'Log out from all devices' })
  @ResponseMessage('Logged out from all devices')
  async logoutAll(@CurrentUser() u: AuthUser) {
    return { revokedSessions: await this.auth.logoutAll(u.id) };
  }

  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({ summary: 'Current authenticated user' })
  me(@CurrentUser() u: AuthUser) {
    return this.auth.me(u.id);
  }

  @ApiBearerAuth()
  @Get('sessions')
  @ApiOperation({ summary: 'List active sessions/devices' })
  sessions(@CurrentUser() u: AuthUser) {
    return this.auth.listSessions(u.id, u.sessionId);
  }

  @ApiBearerAuth()
  @Delete('sessions/:id')
  @ApiOperation({ summary: 'Revoke one session/device' })
  @ResponseMessage('Session revoked')
  async revokeSession(@CurrentUser() u: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.auth.revokeSession(u.id, id);
  }

  @ApiBearerAuth()
  @Post('verify-phone/send')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send a verification OTP to the account phone' })
  @ResponseMessage('Verification code sent')
  sendPhoneVerification(@CurrentUser() u: AuthUser) {
    return this.auth.sendPhoneVerification(u.id);
  }

  @ApiBearerAuth()
  @Post('verify-phone/confirm')
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm phone verification with the OTP' })
  @ResponseMessage('Phone verified')
  confirmPhone(@CurrentUser() u: AuthUser, @Body() dto: ConfirmPhoneDto) {
    return this.auth.confirmPhoneVerification(u.id, dto.otp);
  }
}
