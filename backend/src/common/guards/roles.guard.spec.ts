import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { RolesGuard } from './roles.guard';

function ctx(user?: { role: Role }): ExecutionContext {
  return {
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}
const guardFor = (required?: Role[]) => {
  const reflector = { getAllAndOverride: () => required } as unknown as Reflector;
  return new RolesGuard(reflector);
};

describe('RolesGuard', () => {
  it('allows routes without role metadata', () => expect(guardFor().canActivate(ctx())).toBe(true));

  it('denies USER on ADMIN routes', () => {
    expect(() => guardFor([Role.ADMIN]).canActivate(ctx({ role: Role.USER }))).toThrow(ForbiddenException);
    expect(() => guardFor([Role.ADMIN]).canActivate(ctx({ role: Role.MODERATOR }))).toThrow(ForbiddenException);
  });

  it('is hierarchical: higher roles satisfy lower requirements', () => {
    expect(guardFor([Role.MODERATOR]).canActivate(ctx({ role: Role.ADMIN }))).toBe(true);
    expect(guardFor([Role.ADMIN]).canActivate(ctx({ role: Role.SUPER_ADMIN }))).toBe(true);
    expect(guardFor([Role.ADMIN]).canActivate(ctx({ role: Role.ADMIN }))).toBe(true);
  });

  it('denies when no authenticated user is present', () => {
    expect(() => guardFor([Role.USER]).canActivate(ctx())).toThrow(UnauthorizedException);
  });
});
