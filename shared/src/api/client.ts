import type { ApiEnvelope, PageMeta } from "../types/api";
import { ApiError, errorFromResponse, networkError } from "./error";

export type Query = Record<string, string | number | boolean | undefined | null>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** `false` sends no Authorization header (public data). */
  auth?: boolean;
  /** Server rendering only: Next.js data cache lifetime. */
  next?: { revalidate?: number; tags?: string[] };
}

export interface ClientOptions {
  baseUrl: string;
  getAccessToken?: () => Promise<string | null>;
  /** Called once when the API rejects a token. Resolve with a new token, or null if the session is over. */
  refreshAccessToken?: (rejected: string) => Promise<string | null>;
  fetch?: typeof fetch;
}

export function buildUrl(baseUrl: string, path: string, query?: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const qs = params.toString();
  return `${baseUrl.replace(/\/$/, "")}${path}${qs ? `?${qs}` : ""}`;
}

export function createApiClient(options: ClientOptions) {
  async function send(method: string, path: string, opts: RequestOptions, token: string | null): Promise<Response> {
    const headers: Record<string, string> = { Accept: "application/json", ...opts.headers };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      return await (options.fetch ?? fetch)(buildUrl(options.baseUrl, path, opts.query), {
        method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: opts.signal,
        ...(opts.next && { next: opts.next }),
      });
    } catch (error) {
      if ((error as Error).name === "AbortError") throw error;
      throw networkError();
    }
  }

  async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<ApiEnvelope<T>> {
    const token = opts.auth === false ? null : ((await options.getAccessToken?.()) ?? null);
    let res = await send(method, path, opts, token);

    if (res.status === 401 && token && options.refreshAccessToken) {
      const error = await errorFromResponse(res.clone());
      // INVALID_CREDENTIALS (wrong current password) is also a 401 and must not trigger a refresh.
      if (error.code === "TOKEN_INVALID" || error.code === "UNAUTHORIZED") {
        const next = await options.refreshAccessToken(token);
        if (next) res = await send(method, path, opts, next);
      }
    }

    if (!res.ok) throw await errorFromResponse(res);
    const body = (await res.json().catch(() => null)) as ApiEnvelope<T> | null;
    if (!body || body.success !== true) throw new ApiError("Unexpected response from the server.", res.status, "INTERNAL_ERROR");
    return body;
  }

  const data = async <T>(method: string, path: string, opts?: RequestOptions) => (await request<T>(method, path, opts)).data;

  return {
    request,
    get: <T>(path: string, opts?: RequestOptions) => data<T>("GET", path, opts),
    post: <T>(path: string, opts?: RequestOptions) => data<T>("POST", path, opts),
    put: <T>(path: string, opts?: RequestOptions) => data<T>("PUT", path, opts),
    patch: <T>(path: string, opts?: RequestOptions) => data<T>("PATCH", path, opts),
    delete: <T>(path: string, opts?: RequestOptions) => data<T>("DELETE", path, opts),
    async list<T>(path: string, opts?: RequestOptions): Promise<{ items: T[]; meta: PageMeta }> {
      const body = await request<T[]>("GET", path, opts);
      return { items: body.data, meta: body.meta as unknown as PageMeta };
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
