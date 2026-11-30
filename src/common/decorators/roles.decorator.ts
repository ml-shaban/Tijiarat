import { SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';

export const ROLES_KEY = 'roles';
/**
 * Minimum-role requirement. Roles are hierarchical (USER < MODERATOR < ADMIN < SUPER_ADMIN):
 * `@Roles(Role.MODERATOR)` allows moderators, admins and super admins.
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
