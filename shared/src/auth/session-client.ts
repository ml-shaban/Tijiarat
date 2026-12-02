import { ApiError, errorFromResponse, networkError } from "../api/error";
import { createApiClient } from "../api/client";
import { usersApi } from "../api/users.api";
import { config } from "../config";
import type { ApiEnvelope, BrowserSession, Me } from "../types/api";
import { useSession } from "./session-store";

export const currentAccessToken = () => useSession.getState().accessToken;

async function sessionRequest<T>(action: "login" | "register" | "verify-otp" | "refresh" | "logout", body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/session/${action}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
  } catch {
    throw networkError();
  }
  if (!res.ok) throw await errorFromResponse(res);
  return ((await res.json()) as ApiEnvelope<T>).data;
}

const isSessionOver = (error: unknown) => error instanceof ApiError && [400, 401, 403].includes(error.status);

let pending: Promise<string | null> | null = null;

/** One refresh at a time: per tab through `pending`, across tabs through the Web Locks API. */
export function refreshSession(rejected?: string): Promise<string | null> {
  pending ??= (async () => {
    const run = async () => {
      try {
        const { accessToken } = await sessionRequest<BrowserSession>("refresh", { rejected });
        useSession.setState({ accessToken });
        return accessToken;
      } catch (error) {
        if (!isSessionOver(error)) throw error;
        useSession.getState().signedOut();
        return null;
      }
    };
    return typeof navigator !== "undefined" && navigator.locks ? navigator.locks.request("tj-session-refresh", run) : run();
  })().finally(() => {
    pending = null;
  });
  return pending;
}

/** The API client for client components: attaches the access token and refreshes it once when rejected. */
export const api = createApiClient({ baseUrl: config.apiUrl, getAccessToken: async () => currentAccessToken(), refreshAccessToken: refreshSession });

async function loadUser(): Promise<Me> {
  const user = await usersApi(api).me();
  useSession.getState().signedIn(user);
  return user;
}

/** Restores the session from the cookie after a page load. */
export async function restoreSession(): Promise<void> {
  useSession.getState().loading();
  try {
    if (await refreshSession()) await loadUser();
  } catch (error) {
    if (isSessionOver(error)) useSession.getState().signedOut();
    else useSession.getState().failed();
  }
}

async function start(action: "login" | "register" | "verify-otp", body: unknown) {
  const session = await sessionRequest<BrowserSession>(action, body);
  useSession.setState({ accessToken: session.accessToken });
  await loadUser();
  return session;
}

export const login = (body: { identifier: string; password: string }) => start("login", body);
export const register = (body: { fullName: string; email?: string; phone?: string; password: string }) => start("register", body);

export const verifyOtp = (body: { phone: string; otp: string }) => start("verify-otp", body);

/** Re-reads the account after it changed (profile, avatar, phone verification). */
export const reloadUser = () => loadUser();

export async function logout(): Promise<void> {
  await sessionRequest("logout", {});
  useSession.getState().signedOut();
}
