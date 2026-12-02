import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "../src/api/client";
import { ApiError } from "../src/api/error";
import { can, hasRole } from "../src/lib/permissions";
import { safeNextPath } from "../src/lib/redirect";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const success = (data: unknown, meta = {}) => json(200, { success: true, message: "", data, meta });
const refused = (status: number, code: string, details: unknown[] = []) => json(status, { success: false, message: code, error: { code, details } });

describe("api client", () => {
  it("unwraps the envelope, builds the query and sends the token", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => success([1], { page: 1, total: 1 }));
    const api = createApiClient({ baseUrl: "http://x/api/v1/", getAccessToken: async () => "t", fetch });
    const result = await api.list<number>("/listings", { query: { page: 1, q: "", brand: undefined, negotiable: false } });
    expect(result).toEqual({ items: [1], meta: { page: 1, total: 1 } });
    expect(fetch.mock.calls[0][0]).toBe("http://x/api/v1/listings?page=1&negotiable=false");
    expect((fetch.mock.calls[0][1]!.headers as Record<string, string>).Authorization).toBe("Bearer t");
  });

  it("refreshes once and retries when the token is rejected", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(refused(401, "TOKEN_INVALID")).mockResolvedValueOnce(success("ok"));
    const refresh = vi.fn(async () => "fresh");
    const api = createApiClient({ baseUrl: "http://x", getAccessToken: async () => "stale", refreshAccessToken: refresh, fetch });
    expect(await api.get("/a")).toBe("ok");
    expect(refresh).toHaveBeenCalledWith("stale");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not refresh on a wrong password, and exposes field errors", async () => {
    const refresh = vi.fn(async () => "fresh");
    const fetch = vi.fn()
      .mockResolvedValueOnce(refused(401, "INVALID_CREDENTIALS"))
      .mockResolvedValueOnce(refused(400, "VALIDATION_ERROR", [{ field: "email", messages: ["bad"] }]));
    const api = createApiClient({ baseUrl: "http://x", getAccessToken: async () => "t", refreshAccessToken: refresh, fetch });
    await expect(api.post("/a")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS", status: 401 });
    const error = await api.post("/a").catch((e: ApiError) => e);
    expect((error as ApiError).fieldErrors).toEqual([{ field: "email", messages: ["bad"] }]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("reports network failures as an ApiError", async () => {
    const api = createApiClient({ baseUrl: "http://x", fetch: vi.fn().mockRejectedValue(new TypeError("offline")) });
    await expect(api.get("/a")).rejects.toMatchObject({ code: "NETWORK_ERROR", status: 0 });
  });
});

describe("access rules", () => {
  it("treats a required role as a minimum", () => {
    expect(hasRole("SUPER_ADMIN", "ADMIN")).toBe(true);
    expect(hasRole("USER", "MODERATOR")).toBe(false);
    expect(can("MODERATOR", "users.ban")).toBe(false);
    expect(can("ADMIN", "users.changeRole")).toBe(false);
  });

  it("only redirects to paths on the same site", () => {
    expect(safeNextPath("/account?tab=1")).toBe("/account?tab=1");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/\tevil", "/login", null]) expect(safeNextPath(bad)).toBe("/");
  });
});
