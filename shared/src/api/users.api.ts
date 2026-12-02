import type { Me } from "../types/api";
import type { ApiClient } from "./client";

export const usersApi = (client: ApiClient) => ({
  // Use /users/me rather than /auth/me: every /auth route shares the strict per-IP auth rate limit.
  me: (signal?: AbortSignal) => client.get<Me>("/users/me", { signal }),
});
