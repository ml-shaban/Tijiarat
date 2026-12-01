import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { ErrorCode } from '../constants/error-codes';
import { AuthUser } from '../decorators/current-user.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';

export const RANK: Record<Role, number> = { USER: 0, MODERATOR: 1, ADMIN: 2, SUPER_ADMIN: 3 };

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const user = context.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    // A @Roles route that is also @Public is a misconfiguration: deny rather than allow.
    if (!user) throw new UnauthorizedException({ message: 'Authentication required', code: ErrorCode.UNAUTHORIZED });

    const min = Math.min(...required.map((r) => RANK[r]));
    if (RANK[user.role] < min) {
      throw new ForbiddenException({ message: 'Insufficient permissions', code: ErrorCode.FORBIDDEN });
    }
    return true;
  }
}
