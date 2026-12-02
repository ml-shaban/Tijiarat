import type { Role } from "../types/api";

const RANK: Record<Role, number> = { USER: 0, MODERATOR: 1, ADMIN: 2, SUPER_ADMIN: 3 };

/** Same hierarchy as the backend's RolesGuard: a required role is a minimum. */
export const hasRole = (role: Role, minimum: Role) => RANK[role] >= RANK[minimum];

/**
 * Minimum role per capability, copied from the @Roles() decorators in backend/src.
 * This only decides what to show; the backend enforces access on every request.
 */
export const PERMISSIONS = {
  "dashboard.view": "MODERATOR",
  "listings.moderate": "MODERATOR",
  "listings.feature": "ADMIN",
  "reports.manage": "MODERATOR",
  "reviews.moderate": "MODERATOR",
  "users.view": "MODERATOR",
  "users.warn": "MODERATOR",
  "users.suspend": "MODERATOR",
  "users.ban": "ADMIN",
  "users.restore": "ADMIN",
  "users.forceLogout": "ADMIN",
  "users.changeRole": "SUPER_ADMIN",
  "moderation.history": "MODERATOR",
  "categories.manage": "ADMIN",
  "locations.manage": "ADMIN",
  "settings.manage": "ADMIN",
  "analytics.view": "ADMIN",
  "audit.view": "ADMIN",
} as const satisfies Record<string, Role>;

export type Permission = keyof typeof PERMISSIONS;

export const can = (role: Role, permission: Permission) => hasRole(role, PERMISSIONS[permission]);

export const roleLabel: Record<Role, string> = {
  USER: "Member",
  MODERATOR: "Agent",
  ADMIN: "Admin",
  SUPER_ADMIN: "Super admin",
};
