import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ErrorCode } from '../common/constants/error-codes';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../database/prisma.service';

/** Verifies an access token AND that its session is still live. Reusable by HTTP and WebSocket auth. */
@Injectable()
export class AuthenticatorService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async authenticate(token: string): Promise<AuthUser> {
    const unauth = () => new UnauthorizedException({ message: 'Invalid or expired access token', code: ErrorCode.TOKEN_INVALID });

    let payload: { sub?: string; sid?: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw unauth();
    }
    if (!payload.sub || !payload.sid) throw unauth();
    return this.checkSession(payload.sub, payload.sid);
  }

  /**
   * Is this session still live and its user allowed in? Used on every HTTP request and, for long-lived
   * WebSocket connections, periodically (the access token itself may have expired by then; the session decides).
   */
  async checkSession(userId: string, sessionId: string): Promise<AuthUser> {
    const unauth = () => new UnauthorizedException({ message: 'Invalid or expired access token', code: ErrorCode.TOKEN_INVALID });
    const payload = { sub: userId, sid: sessionId };
    const session = await this.prisma.userSession.findUnique({
      where: { id: payload.sid },
      select: {
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: { select: { id: true, role: true, status: true, deletedAt: true } },
      },
    });
    if (!session || session.userId !== payload.sub || session.revokedAt || session.expiresAt < new Date()) throw unauth();

    const { user } = session;
    if (user.deletedAt || user.status === 'BANNED' || user.status === 'DEACTIVATED') {
      throw new ForbiddenException({ message: 'Account is not available', code: ErrorCode.ACCOUNT_BLOCKED });
    }
    // Role/status come from the database, never from the token, so changes apply immediately.
    return { id: user.id, role: user.role, status: user.status, sessionId: payload.sid };
  }
}
