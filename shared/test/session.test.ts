import { describe, expect, it, vi } from "vitest";
import { createSessionHandler } from "../src/server/session";

const ORIGIN = "http://localhost:3200";
const jwt = (expiresInSeconds: number, id = "a") =>
  `h.${Buffer.from(JSON.stringify({ id, exp: Math.floor(Date.now() / 1000) + expiresInSeconds })).toString("base64url")}.s`;
const tokens = (id = "new") => ({ accessToken: jwt(900, id), refreshToken: `sid.${id}`, tokenType: "Bearer", expiresIn: 900 });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const success = (data: unknown) => json(200, { success: true, message: "", data, meta: {} });
const refused = (status: number, code: string) => json(status, { success: false, message: code, error: { code, details: [] } });

function request(action: string, { cookie, body, origin = ORIGIN }: { cookie?: string; body?: unknown; origin?: string | null } = {}) {
  const headers: Record<string, string> = { host: "localhost:3200", "x-forwarded-for": "203.0.113.7" };
  if (origin) headers.origin = origin;
  if (cookie) headers.cookie = cookie;
  return new Request(`${ORIGIN}/api/session/${action}`, { method: "POST", headers, body: JSON.stringify(body ?? {}) });
}

const user = (role: string) => ({ id: "u1", role });
const setup = (impl: (url: string, init: RequestInit) => Response | Promise<Response>, scope: "public" | "agent" | "admin" = "public", env = {}) => {
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => impl(String(url), init!));
  return { fetch, handle: createSessionHandler({ scope, env, fetch }) };
};

describe("sign in", () => {
  it("keeps the refresh token in an httpOnly cookie and out of the response", async () => {
    const { handle, fetch } = setup(() => success({ user: user("USER"), tokens: tokens() }));
    const res = await handle(request("login", { body: { identifier: "a@b.pk", password: "x" } }), "login");
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain("sid.new");
    expect(res.headers.getSetCookie()[0]).toMatch(/^tj_session_rt=sid\.new;.*HttpOnly; SameSite=Lax/);
    expect((fetch.mock.calls[0][1]!.headers as Record<string, string>)["x-forwarded-for"]).toBe("203.0.113.7");
  });

  it("refuses an account below the dashboard's role and ends the session it just created", async () => {
    const { handle, fetch } = setup((url) => (url.endsWith("/auth/login") ? success({ user: user("MODERATOR"), tokens: tokens() }) : success(null)), "admin");
    const res = await handle(request("login"), "login");
    expect(res.status).toBe(403);
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(String(fetch.mock.calls[1][0])).toMatch(/\/auth\/logout$/);
  });

  it("scopes cookies: shared domain for the marketplace, host-only for staff", async () => {
    const env = { NODE_ENV: "production", SESSION_COOKIE_DOMAIN: ".example.pk" };
    const ok = () => success({ user: user("SUPER_ADMIN"), tokens: tokens() });
    const shared = await setup(ok, "public", env).handle(request("login"), "login");
    const staff = await setup(ok, "admin", env).handle(request("login"), "login");
    expect(shared.headers.getSetCookie()[0]).toMatch(/^__Secure-tj_session_rt=.*Secure; Domain=\.example\.pk/);
    expect(staff.headers.getSetCookie()[0]).toMatch(/^__Host-tj_admin_rt=.*Secure$/);
  });

  it("rejects requests from other origins without calling the API", async () => {
    const { handle, fetch } = setup(() => success(null));
    expect((await handle(request("login", { origin: "https://evil.example" }), "login")).status).toBe(403);
    expect((await handle(request("refresh", { origin: null }), "refresh")).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("has no registration on staff dashboards", async () => {
    const { handle } = setup(() => success(null), "agent");
    expect((await handle(request("register"), "register")).status).toBe(404);
  });
});

describe("refresh", () => {
  const cookie = (access?: string) => `tj_session_rt=sid.old${access ? `; tj_session_at=${access}` : ""}`;

  it("reuses a still-valid access token without rotating", async () => {
    const { handle, fetch } = setup(() => success(tokens()));
    const access = jwt(600);
    const res = await handle(request("refresh", { cookie: cookie(access) }), "refresh");
    expect((await res.json()).data.accessToken).toBe(access);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rotates when the API rejected that token", async () => {
    const { handle, fetch } = setup(() => success(tokens()));
    const access = jwt(600);
    await handle(request("refresh", { cookie: cookie(access), body: { rejected: access } }), "refresh");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("sends one refresh to the API for concurrent and immediately repeated requests", async () => {
    const { handle, fetch } = setup(async () => success(tokens()));
    const responses = await Promise.all([1, 2, 3].map(() => handle(request("refresh", { cookie: cookie() }), "refresh")));
    responses.push(await handle(request("refresh", { cookie: cookie() }), "refresh"));
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("clears the cookies only when the API says the session is over", async () => {
    const over = await setup(() => refused(401, "TOKEN_INVALID")).handle(request("refresh", { cookie: cookie() }), "refresh");
    expect(over.headers.getSetCookie().every((c) => c.includes("Max-Age=0"))).toBe(true);
    for (const impl of [() => refused(429, "RATE_LIMITED"), () => refused(500, "INTERNAL_ERROR"), () => Promise.reject(new Error("down"))]) {
      const res = await setup(impl).handle(request("refresh", { cookie: cookie() }), "refresh");
      expect(res.status).toBeGreaterThanOrEqual(429);
      expect(res.headers.getSetCookie()).toEqual([]);
    }
  });
});

describe("sign out and delegation", () => {
  it("revokes the session and clears cookies", async () => {
    const { handle, fetch } = setup(() => success(null));
    const res = await handle(request("logout", { cookie: `tj_session_rt=sid.old; tj_session_at=${jwt(600)}` }), "logout");
    expect((await res.json()).data.revoked).toBe(true);
    expect(String(fetch.mock.calls[0][0])).toMatch(/\/auth\/logout$/);
    expect(res.headers.getSetCookie()).toHaveLength(2);
  });

  it("forwards to the marketplace app, keeping cookies", async () => {
    const { handle, fetch } = setup(() => {
      const headers = new Headers();
      headers.append("Set-Cookie", "a=1");
      headers.append("Set-Cookie", "b=2");
      return new Response("{}", { headers });
    }, "public", { SESSION_DELEGATE_URL: "http://web:3200" });
    const res = await handle(request("refresh", { cookie: "tj_session_rt=x" }), "refresh");
    expect(String(fetch.mock.calls[0][0])).toBe("http://web:3200/api/session/refresh");
    expect(res.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
  });
});
