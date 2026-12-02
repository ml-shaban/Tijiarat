import { ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import { ErrorCode } from '../common/constants/error-codes';
import { ClientMeta } from '../common/decorators/current-user.decorator';
import { randomToken, safeEqual, sha256 } from '../common/utils/crypto.util';
import { AppConfigService } from '../config/app-config.service';
import { DomainEvents } from '../common/events/domain-events.service';
import { PrismaService } from '../database/prisma.service';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}
type Meta = ClientMeta & { deviceName?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;

/**
 * Refresh tokens are opaque `<sessionId>.<secret>` strings; only sha256(secret) is stored.
 * Every refresh rotates the secret. Presenting the *previous* secret again means the token was
 * stolen or replayed, so the whole session is revoked.
 */
@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: AppConfigService,
    private readonly events: DomainEvents,
  ) {}

  private invalid(message = 'Invalid or expired refresh token') {
    return new UnauthorizedException({ message, code: ErrorCode.TOKEN_INVALID });
  }
  private expiry() {
    return new Date(Date.now() + this.config.get('REFRESH_TOKEN_TTL_DAYS') * DAY_MS);
  }
  private async sign(userId: string, sessionId: string, secret: string): Promise<TokenPair> {
    const expiresIn = this.config.get('ACCESS_TOKEN_TTL_SECONDS');
    const accessToken = await this.jwt.signAsync({ sub: userId, sid: sessionId }, { expiresIn });
    return { accessToken, refreshToken: `${sessionId}.${secret}`, tokenType: 'Bearer', expiresIn };
  }

  async issue(userId: string, meta: Meta): Promise<TokenPair> {
    const sessionId = randomUUID();
    const secret = randomToken();
    await this.prisma.userSession.create({
      data: {
        id: sessionId,
        userId,
        refreshTokenHash: sha256(secret),
        userAgent: meta.userAgent,
        ip: meta.ip,
        deviceName: meta.deviceName,
        expiresAt: this.expiry(),
      },
    });
    return this.sign(userId, sessionId, secret);
  }

  async rotate(refreshToken: string, meta: Meta): Promise<{ tokens: TokenPair; userId: string }> {
    const [sessionId, secret, ...rest] = refreshToken.split('.');
    if (!sessionId || !secret || rest.length || !UUID.test(sessionId)) throw this.invalid();

    const session = await this.prisma.userSession.findUnique({
      where: { id: sessionId },
      include: { user: { select: { status: true, deletedAt: true } } },
    });
    if (!session || session.revokedAt || session.expiresAt < new Date()) throw this.invalid();

    const presented = sha256(secret);
    if (!safeEqual(presented, session.refreshTokenHash)) {
      if (session.prevRefreshTokenHash && safeEqual(presented, session.prevRefreshTokenHash)) {
        await this.prisma.userSession.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
        this.logger.warn({ sessionId, userId: session.userId }, 'Refresh token reuse detected; session revoked');
        this.events.emit('session.revoked', { userId: session.userId, sessionId });
      }
      throw this.invalid();
    }
    if (session.user.deletedAt || ['BANNED', 'DEACTIVATED'].includes(session.user.status)) {
      throw new ForbiddenException({ message: 'Account is not available', code: ErrorCode.ACCOUNT_BLOCKED });
    }

    const next = randomToken();
    // Compare-and-swap: of two concurrent refreshes with the same token, only one wins.
    const { count } = await this.prisma.userSession.updateMany({
      where: { id: sessionId, refreshTokenHash: session.refreshTokenHash, revokedAt: null },
      data: {
        prevRefreshTokenHash: session.refreshTokenHash,
        refreshTokenHash: sha256(next),
        lastUsedAt: new Date(),
        expiresAt: this.expiry(),
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
    });
    if (count !== 1) throw this.invalid();
    await this.prisma.user.update({ where: { id: session.userId }, data: { lastActiveAt: new Date() } });
    return { tokens: await this.sign(session.userId, sessionId, next), userId: session.userId };
  }

  async revoke(userId: string, sessionId: string): Promise<boolean> {
    const { count } = await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 1) this.events.emit('session.revoked', { userId, sessionId });
    return count === 1;
  }

  async revokeAll(userId: string): Promise<number> {
    const { count } = await this.prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count) this.events.emit('session.revoked', { userId, sessionId: null });
    return count;
  }

  async list(userId: string, currentSessionId: string) {
    const rows = await this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: { id: true, deviceName: true, userAgent: true, ip: true, lastUsedAt: true, createdAt: true },
    });
    return rows.map((r) => ({ ...r, current: r.id === currentSessionId }));
  }
}
