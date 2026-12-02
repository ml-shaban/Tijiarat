import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { ErrorCode } from '../../common/constants/error-codes';
import { IS_PUBLIC_KEY, OPTIONAL_AUTH_KEY } from '../../common/decorators/public.decorator';
import { AuthenticatorService } from '../authenticator.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authenticator: AuthenticatorService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets);
    const optional = this.reflector.getAllAndOverride<boolean>(OPTIONAL_AUTH_KEY, targets);

    const req = context.switchToHttp().getRequest<Request & { user?: unknown }>();
    if (isPublic && !(optional && req.headers.authorization)) return true;

    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException({ message: 'Authentication required', code: ErrorCode.UNAUTHORIZED });
    }
    req.user = await this.authenticator.authenticate(token);
    return true;
  }
}
