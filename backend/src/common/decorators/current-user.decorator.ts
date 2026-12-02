import { ExecutionContext, createParamDecorator } from '@nestjs/common';
import { AccountStatus, Role } from '@prisma/client';
import { Request } from 'express';

export interface AuthUser {
  id: string;
  role: Role;
  status: AccountStatus;
  sessionId: string;
}

export interface ClientMeta {
  ip: string | null;
  userAgent: string | null;
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return (ctx.switchToHttp().getRequest() as Request & { user: AuthUser }).user;
});

export const Client = createParamDecorator((_: unknown, ctx: ExecutionContext): ClientMeta => {
  const req = ctx.switchToHttp().getRequest<Request>();
  const ua = req.headers['user-agent'];
  return { ip: req.ip ?? null, userAgent: ua ? String(ua).slice(0, 300) : null };
});
