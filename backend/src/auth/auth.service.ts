import { BadRequestException, ConflictException, ForbiddenException, HttpException, Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { User } from '@prisma/client';
import Redis from 'ioredis';
import { ErrorCode } from '../common/constants/error-codes';
import { ClientMeta } from '../common/decorators/current-user.decorator';
import { sha256 } from '../common/utils/crypto.util';
import { normalizePkPhone } from '../common/utils/phone.util';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { LoginDto, RegisterDto } from './dto/auth.dto';
import { OtpService } from './otp.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';

type Meta = ClientMeta & { deviceName?: string };

export function toSafeUser(u: User) {
  return {
    id: u.id,
    fullName: u.fullName,
    email: u.email,
    phone: u.phone,
    avatarUrl: u.avatarUrl,
    role: u.role,
    status: u.status,
    emailVerified: !!u.emailVerifiedAt,
    phoneVerified: !!u.phoneVerifiedAt,
    createdAt: u.createdAt,
  };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly otp: OtpService,
    private readonly config: AppConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  // ---------- registration & login ----------

  async register(dto: RegisterDto, meta: Meta) {
    if (!dto.email && !dto.phone) {
      throw new BadRequestException({
        message: 'Validation failed',
        code: ErrorCode.VALIDATION_ERROR,
        details: [{ field: 'email', messages: ['Provide an email address and/or a phone number'] }],
      });
    }
    const clash = await this.prisma.user.findFirst({
      where: { OR: [...(dto.email ? [{ email: dto.email }] : []), ...(dto.phone ? [{ phone: dto.phone }] : [])] },
      select: { id: true },
    });
    if (clash) {
      throw new ConflictException({ message: 'An account with this email or phone already exists', code: ErrorCode.ACCOUNT_EXISTS });
    }

    const user = await this.prisma.user.create({
      data: {
        fullName: dto.fullName,
        email: dto.email,
        phone: dto.phone,
        passwordHash: await this.passwords.hash(dto.password),
        lastActiveAt: new Date(),
      },
    });

    let phoneVerificationSent = false;
    if (user.phone) {
      try {
        await this.otp.issue('VERIFY_PHONE', user.phone);
        phoneVerificationSent = true;
      } catch (err) {
        // Registration still succeeds; the user can request a new code via /auth/verify-phone/send.
        this.logger.warn({ userId: user.id, err: (err as Error).message }, 'Could not send phone verification code');
      }
    }
    return { user: toSafeUser(user), tokens: await this.tokens.issue(user.id, meta), phoneVerificationSent };
  }

  async login(dto: LoginDto, meta: Meta) {
    const isEmail = dto.identifier.includes('@');
    const email = isEmail ? dto.identifier.toLowerCase() : null;
    const phone = isEmail ? null : normalizePkPhone(dto.identifier);
    const idKey = `login:fail:id:${sha256(email ?? phone ?? dto.identifier.toLowerCase())}`;
    const ipKey = `login:fail:ip:${meta.ip ?? 'unknown'}`;

    await this.assertNotLocked(idKey, ipKey);

    const user = email || phone
      ? await this.prisma.user.findFirst({ where: { deletedAt: null, ...(email ? { email } : { phone }) } })
      : null;

    let ok = false;
    if (user?.passwordHash) ok = await this.passwords.verify(user.passwordHash, dto.password);
    else await this.passwords.verifyDummy(dto.password);

    if (!user || !ok) {
      await this.recordFailure(idKey, ipKey);
      throw new UnauthorizedException({ message: 'Invalid credentials', code: ErrorCode.INVALID_CREDENTIALS });
    }
    this.assertUsable(user);
    await this.redis.del(idKey);
    return this.startSession(user, meta);
  }

  // ---------- OTP login ----------

  async sendLoginOtp(phone: string) {
    const user = await this.prisma.user.findFirst({ where: { phone, deletedAt: null }, select: { status: true } });
    const deliverable = !!user && user.status !== 'BANNED' && user.status !== 'DEACTIVATED';
    // Identical response whether or not the account exists (no enumeration).
    return this.otp.issue('LOGIN', phone, { deliver: deliverable });
  }

  async verifyLoginOtp(phone: string, code: string, meta: Meta) {
    await this.otp.verify('LOGIN', phone, code);
    const user = await this.prisma.user.findFirst({ where: { phone, deletedAt: null } });
    if (!user) throw new HttpException({ message: 'Invalid or expired code', code: ErrorCode.OTP_INVALID }, 400);
    this.assertUsable(user);
    // Receiving the code proves ownership of the number.
    const verified = user.phoneVerifiedAt ? user : await this.prisma.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: new Date() } });
    return this.startSession(verified, meta);
  }

  // ---------- phone verification (authenticated) ----------

  async sendPhoneVerification(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.phone) throw new BadRequestException({ message: 'No phone number on this account', code: ErrorCode.BAD_REQUEST });
    if (user.phoneVerifiedAt) throw new ConflictException({ message: 'Phone number is already verified', code: ErrorCode.CONFLICT });
    return this.otp.issue('VERIFY_PHONE', user.phone);
  }

  async confirmPhoneVerification(userId: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.phone) throw new BadRequestException({ message: 'No phone number on this account', code: ErrorCode.BAD_REQUEST });
    await this.otp.verify('VERIFY_PHONE', user.phone, code);
    const updated = await this.prisma.user.update({ where: { id: userId }, data: { phoneVerifiedAt: user.phoneVerifiedAt ?? new Date() } });
    return toSafeUser(updated);
  }

  // ---------- tokens & sessions ----------

  async refresh(refreshToken: string, meta: Meta) {
    return (await this.tokens.rotate(refreshToken, meta)).tokens;
  }

  logout(userId: string, sessionId: string) {
    return this.tokens.revoke(userId, sessionId);
  }

  logoutAll(userId: string) {
    return this.tokens.revokeAll(userId);
  }

  listSessions(userId: string, currentSessionId: string) {
    return this.tokens.list(userId, currentSessionId);
  }

  async revokeSession(userId: string, sessionId: string) {
    if (!(await this.tokens.revoke(userId, sessionId))) {
      throw new HttpException({ message: 'Session not found', code: ErrorCode.NOT_FOUND }, 404);
    }
  }

  async me(userId: string) {
    return toSafeUser(await this.prisma.user.findUniqueOrThrow({ where: { id: userId } }));
  }

  // ---------- helpers ----------

  private async startSession(user: User, meta: Meta) {
    await this.prisma.user.update({ where: { id: user.id }, data: { lastActiveAt: new Date() } });
    return { user: toSafeUser(user), tokens: await this.tokens.issue(user.id, meta) };
  }

  private assertUsable(user: User) {
    if (user.status === 'BANNED' || user.status === 'DEACTIVATED') {
      throw new ForbiddenException({ message: 'Account is not available', code: ErrorCode.ACCOUNT_BLOCKED });
    }
  }

  private async assertNotLocked(idKey: string, ipKey: string) {
    const max = this.config.get('LOGIN_MAX_FAILURES');
    const [id, ip] = await this.redis.mget(idKey, ipKey);
    if (Number(id ?? 0) >= max || Number(ip ?? 0) >= max * 5) {
      const ttl = Math.max(await this.redis.ttl(Number(id ?? 0) >= max ? idKey : ipKey), 1);
      throw new HttpException(
        { message: 'Too many failed attempts. Try again later.', code: ErrorCode.ACCOUNT_LOCKED, details: [{ retryAfterSeconds: ttl }] },
        429,
      );
    }
  }

  private async recordFailure(idKey: string, ipKey: string) {
    const ttl = this.config.get('LOGIN_LOCKOUT_SECONDS');
    for (const key of [idKey, ipKey]) {
      if ((await this.redis.incr(key)) === 1) await this.redis.expire(key, ttl);
    }
  }
}
