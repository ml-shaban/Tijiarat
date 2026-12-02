import type { Role } from "../types/api";

/**
 * `public` is shared by the marketplace and the seller dashboard (one sign-in across both subdomains).
 * Staff dashboards use their own cookies that never leave their own host.
 */
export type SessionScope = "public" | "agent" | "admin";

export const SCOPES: Record<SessionScope, { cookie: string; minRole: Role; shared: boolean }> = {
  public: { cookie: "tj_session", minRole: "USER", shared: true },
  agent: { cookie: "tj_agent", minRole: "MODERATOR", shared: false },
  admin: { cookie: "tj_admin", minRole: "ADMIN", shared: false },
};

export function cookieSettings(scope: SessionScope, env: Record<string, string | undefined> = process.env) {
  const { cookie, shared } = SCOPES[scope];
  const secure = env.SESSION_COOKIE_SECURE ? env.SESSION_COOKIE_SECURE !== "false" : env.NODE_ENV === "production";
  const domain = shared ? env.SESSION_COOKIE_DOMAIN || undefined : undefined;
  // __Host- cookies cannot be set or overwritten by sibling subdomains.
  const prefix = !secure ? "" : domain ? "__Secure-" : "__Host-";
  return { refreshName: `${prefix}${cookie}_rt`, accessName: `${prefix}${cookie}_at`, secure, domain };
}
