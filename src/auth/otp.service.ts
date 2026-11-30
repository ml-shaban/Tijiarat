import { HttpException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { randomInt } from 'crypto';
import Redis from 'ioredis';
import { ErrorCode } from '../common/constants/error-codes';
import { safeEqual, sha256 } from '../common/utils/crypto.util';
import { AppConfigService } from '../config/app-config.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { SMS_PROVIDER, SmsProvider } from './sms/sms.provider';

export type OtpPurpose = 'LOGIN' | 'VERIFY_PHONE';

@Injectable()
export class OtpService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
    private readonly config: AppConfigService,
  ) {}

  private key(purpose: OtpPurpose, phone: string) {
    return `otp:${purpose}:${phone}`;
  }
  private hashCode(purpose: OtpPurpose, phone: string, code: string) {
    return sha256(`${this.config.get('OTP_PEPPER')}:${purpose}:${phone}:${code}`);
  }

  /** Enforces cooldown + hourly cap, stores the hashed code in Redis and dispatches the SMS. */
  async issue(purpose: OtpPurpose, phone: string, opts: { deliver?: boolean } = {}): Promise<{ expiresIn: number; resendAfter: number }> {
    const cooldown = this.config.get('OTP_RESEND_COOLDOWN_SECONDS');
    const ttl = this.config.get('OTP_TTL_SECONDS');
    const cdKey = `otp:cd:${purpose}:${phone}`;

    if (cooldown > 0) {
      const ok = await this.redis.set(cdKey, '1', 'EX', cooldown, 'NX');
      if (!ok) {
        const wait = await this.redis.ttl(cdKey);
        throw this.limited(`Please wait ${Math.max(wait, 1)}s before requesting another code`, wait);
      }
    }

    const hourKey = `otp:hour:${phone}`;
    const sends = await this.redis.incr(hourKey);
    if (sends === 1) await this.redis.expire(hourKey, 3600);
    if (sends > this.config.get('OTP_MAX_SENDS_PER_HOUR')) {
      throw this.limited('Too many codes requested. Try again later.', await this.redis.ttl(hourKey));
    }

    // deliver=false: caller wants identical behavior for unknown accounts (anti-enumeration).
    if (opts.deliver !== false) {
      const len = this.config.get('OTP_LENGTH');
      const code = String(randomInt(0, 10 ** len)).padStart(len, '0');
      const key = this.key(purpose, phone);
      await this.redis.multi().hset(key, { h: this.hashCode(purpose, phone, code), a: 0 }).expire(key, ttl).exec();
      try {
        await this.sms.send(phone, `Your Tijiarat verification code is ${code}. It expires in ${Math.ceil(ttl / 60)} minutes. Do not share it.`);
      } catch {
        await this.redis.del(key, cdKey);
        throw new ServiceUnavailableException({ message: 'Could not send SMS. Please try again.', code: ErrorCode.SERVICE_UNAVAILABLE });
      }
    }
    return { expiresIn: ttl, resendAfter: cooldown };
  }

  /** Single-use: the code is consumed on success, and burned after too many wrong attempts. */
  async verify(purpose: OtpPurpose, phone: string, code: string): Promise<void> {
    const key = this.key(purpose, phone);
    const stored = await this.redis.hgetall(key);
    if (!stored.h) throw this.invalid();

    const attempts = await this.redis.hincrby(key, 'a', 1);
    if (attempts > this.config.get('OTP_MAX_ATTEMPTS')) {
      await this.redis.del(key);
      throw this.invalid();
    }
    if (!safeEqual(stored.h, this.hashCode(purpose, phone, code))) throw this.invalid();
    // Delete returns 1 only for the first successful verifier (guards concurrent replay).
    if ((await this.redis.del(key)) !== 1) throw this.invalid();
  }

  private invalid() {
    return new HttpException({ message: 'Invalid or expired code', code: ErrorCode.OTP_INVALID }, 400);
  }
  private limited(message: string, retryAfter: number) {
    return new HttpException({ message, code: ErrorCode.OTP_RATE_LIMITED, details: [{ retryAfterSeconds: Math.max(retryAfter, 1) }] }, 429);
  }
}
