import { createHash } from "node:crypto";
import { hasRole } from "../lib/permissions";
import type { ApiEnvelope, ApiErrorEnvelope, AuthResult, TokenPair } from "../types/api";
import { cookieSettings, SCOPES, type SessionScope } from "./scopes";

/*
 * Each app's /api/session/* routes. They keep both tokens in httpOnly cookies and hand only the
 * short-lived access token to the browser. The backend revokes a session if a rotated refresh token
 * is replayed, so refreshing is deduplicated here and skipped while the access token is still good.
 */

export interface SessionOptions {
  scope: SessionScope;
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
}

const REFRESH_MAX_AGE = 30 * 24 * 60 * 60; // matches the backend's REFRESH_TOKEN_TTL_DAYS default
const EXPIRY_MARGIN_S = 60;
const REUSE_WINDOW_MS = 20_000;

type RefreshOutcome = { ok: true; tokens: TokenPair } | { ok: false; status: number; body: ApiErrorEnvelope };

const failure = (code: string, message: string): ApiErrorEnvelope => ({ success: false, message, error: { code, details: [] } });
const unavailable = () => failure("SERVICE_UNAVAILABLE", "Sign-in is temporarily unavailable. Try again shortly.");

function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return undefined;
}

/** Reads `exp` only to decide whether to refresh. The backend verifies the signature on every request. */
export function secondsLeft(accessToken: string, now = Date.now()): number {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString()) as { exp?: number };
    return (payload.exp ?? 0) - Math.floor(now / 1000);
  } catch {
    return 0;
  }
}

export function createSessionHandler({ scope, env = process.env, fetch: fetchImpl }: SessionOptions) {
  const inFlight = new Map<string, Promise<RefreshOutcome>>();
  const doFetch: typeof fetch = (...args) => (fetchImpl ?? fetch)(...args);
  const apiUrl = () => (env.API_INTERNAL_URL || env.NEXT_PUBLIC_API_URL || "http://localhost:3000/api/v1").replace(/\/$/, "");

  function cookie(name: string, value: string, maxAge: number) {
    const { secure, domain } = cookieSettings(scope, env);
    return [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`, secure && "Secure", domain && `Domain=${domain}`]
      .filter(Boolean)
      .join("; ");
  }

  function sessionCookies(tokens: TokenPair) {
    const names = cookieSettings(scope, env);
    return [cookie(names.refreshName, tokens.refreshToken, REFRESH_MAX_AGE), cookie(names.accessName, tokens.accessToken, tokens.expiresIn)];
  }

  function clearedCookies() {
    const names = cookieSettings(scope, env);
    return [cookie(names.refreshName, "", 0), cookie(names.accessName, "", 0)];
  }

  function reply(status: number, body: unknown, cookies: string[] = []) {
    const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
    for (const value of cookies) headers.append("Set-Cookie", value);
    return new Response(JSON.stringify(body), { status, headers });
  }
  const ok = (data: unknown, cookies: string[] = []) => reply(200, { success: true, message: "OK", data, meta: {} }, cookies);

  /** The API sees this server's address, so pass the visitor's on (rate limits and session list depend on it). */
  function clientHeaders(request: Request) {
    const headers: Record<string, string> = {};
    for (const name of ["user-agent", "x-forwarded-for", "x-request-id"]) {
      const value = request.headers.get(name);
      if (value) headers[name] = value;
    }
    return headers;
  }

  async function callApi(request: Request, path: string, body?: unknown, accessToken?: string) {
    return doFetch(`${apiUrl()}${path}`, {
      method: "POST",
      cache: "no-store",
      headers: {
        ...clientHeaders(request),
        "Content-Type": "application/json",
        ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
      },
      body: JSON.stringify(body ?? {}),
    });
  }

  function rotate(request: Request, refreshToken: string): Promise<RefreshOutcome> {
    const key = createHash("sha256").update(refreshToken).digest("hex");
    const existing = inFlight.get(key);
    if (existing) return existing;

    const run = (async (): Promise<RefreshOutcome> => {
      try {
        const res = await callApi(request, "/auth/refresh", { refreshToken });
        const body = await res.json();
        if (res.ok) return { ok: true, tokens: (body as ApiEnvelope<TokenPair>).data };
        return { ok: false, status: res.status, body: body as ApiErrorEnvelope };
      } catch {
        return { ok: false, status: 503, body: unavailable() };
      }
    })();

    inFlight.set(key, run);
    void run.then((outcome) => {
      // Keep a successful result briefly: a second tab may still be sending the old cookie.
      if (outcome.ok) setTimeout(() => inFlight.delete(key), REUSE_WINDOW_MS).unref?.();
      else inFlight.delete(key);
    });
    return run;
  }

  /** Only a definite "no" from the API ends the session. Rate limits and outages must not sign anyone out. */
  const sessionIsOver = (status: number) => status === 400 || status === 401 || status === 403;

  async function signIn(request: Request, path: "/auth/login" | "/auth/register" | "/auth/verify-otp") {
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== "object") return reply(400, failure("BAD_REQUEST", "Malformed request body"));

    const res = await callApi(request, path, input);
    const body = await res.json();
    if (!res.ok) return reply(res.status, body);

    const { user, tokens, phoneVerificationSent } = (body as ApiEnvelope<AuthResult>).data;
    if (!hasRole(user.role, SCOPES[scope].minRole)) {
      await callApi(request, "/auth/logout", undefined, tokens.accessToken).catch(() => undefined);
      return reply(403, failure("FORBIDDEN", "This account does not have access to this dashboard."));
    }
    return ok({ accessToken: tokens.accessToken, user, phoneVerificationSent }, sessionCookies(tokens));
  }

  async function refresh(request: Request) {
    const names = cookieSettings(scope, env);
    const refreshToken = readCookie(request, names.refreshName);
    if (!refreshToken) return reply(401, failure("UNAUTHORIZED", "Not signed in"), clearedCookies());

    const { rejected } = ((await request.json().catch(() => null)) ?? {}) as { rejected?: string };
    const current = readCookie(request, names.accessName);
    if (current && current !== rejected && secondsLeft(current) > EXPIRY_MARGIN_S) return ok({ accessToken: current });

    const outcome = await rotate(request, refreshToken);
    if (outcome.ok) return ok({ accessToken: outcome.tokens.accessToken }, sessionCookies(outcome.tokens));
    return reply(outcome.status, outcome.body, sessionIsOver(outcome.status) ? clearedCookies() : []);
  }

  async function logout(request: Request) {
    const names = cookieSettings(scope, env);
    const refreshToken = readCookie(request, names.refreshName);
    let accessToken = readCookie(request, names.accessName);
    let revoked = !refreshToken;

    if (refreshToken) {
      try {
        if (!accessToken || secondsLeft(accessToken) <= 0) {
          const outcome = await rotate(request, refreshToken);
          accessToken = outcome.ok ? outcome.tokens.accessToken : undefined;
        }
        if (accessToken) revoked = (await callApi(request, "/auth/logout", undefined, accessToken)).ok;
      } catch {
        revoked = false;
      }
    }
    return ok({ revoked }, clearedCookies());
  }

  /** Cross-site request forgery check: these routes act on cookies, so the page calling them must be ours. */
  function originAllowed(request: Request) {
    const origin = request.headers.get("origin");
    if (!origin) return false;
    const trusted = (env.SESSION_TRUSTED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (trusted.includes(origin)) return true;
    try {
      return new URL(origin).host === request.headers.get("host");
    } catch {
      return false;
    }
  }

  /**
   * The seller app forwards to the marketplace app so that a single process refreshes the shared
   * session; two processes rotating the same token would get the session revoked.
   */
  async function delegate(request: Request, action: string, target: string) {
    const headers: Record<string, string> = { ...clientHeaders(request), "Content-Type": "application/json" };
    for (const name of ["cookie", "origin"]) {
      const value = request.headers.get(name);
      if (value) headers[name] = value;
    }
    const res = await doFetch(`${target.replace(/\/$/, "")}/api/session/${action}`, {
      method: "POST",
      cache: "no-store",
      headers,
      body: await request.text(),
    });
    const out = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
    for (const value of res.headers.getSetCookie()) out.append("Set-Cookie", value);
    return new Response(await res.text(), { status: res.status, headers: out });
  }

  return async function handle(request: Request, action: string): Promise<Response> {
    if (!["login", "register", "verify-otp", "refresh", "logout"].includes(action)) return reply(404, failure("NOT_FOUND", "Not found"));
    if (action === "register" && scope !== "public") return reply(404, failure("NOT_FOUND", "Not found"));
    if (!originAllowed(request)) return reply(403, failure("FORBIDDEN", "Request origin not allowed"));

    try {
      if (env.SESSION_DELEGATE_URL) return await delegate(request, action, env.SESSION_DELEGATE_URL);
      if (action === "login") return await signIn(request, "/auth/login");
      if (action === "register") return await signIn(request, "/auth/register");
      if (action === "verify-otp") return await signIn(request, "/auth/verify-otp");
      if (action === "refresh") return await refresh(request);
      return await logout(request);
    } catch {
      return reply(503, unavailable());
    }
  };
}

/** `export const { POST } = sessionRoute("public")` in app/api/session/[action]/route.ts */
export function sessionRoute(scope: SessionScope) {
  const handle = createSessionHandler({ scope });
  return {
    POST: async (request: Request, context: { params: Promise<{ action: string }> }) => handle(request, (await context.params).action),
  };
}
