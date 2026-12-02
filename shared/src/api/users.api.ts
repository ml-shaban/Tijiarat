import type { Me } from "../types/api";
import type { PresignedUpload, PublicProfile, Review, SessionInfo } from "../types/marketplace";
import type { ApiClient, RequestOptions } from "./client";

export const usersApi = (client: ApiClient) => ({
  // Use /users/me rather than /auth/me: every /auth route shares the strict per-IP auth rate limit.
  me: (signal?: AbortSignal) => client.get<Me>("/users/me", { signal }),
  update: (body: { fullName?: string; bio?: string | null; locationId?: string | null }) => client.patch<Me>("/users/me", { body }),
  changePassword: (body: { currentPassword?: string; newPassword: string }) => client.post<{ otherSessionsRevoked: number }>("/users/me/change-password", { body }),
  notificationPrefs: (body: Partial<Me["notificationPrefs"]>) => client.patch<Me["notificationPrefs"]>("/users/me/notification-preferences", { body }),
  deleteAccount: (password: string) => client.delete<null>("/users/me", { body: { password } }),
  presignAvatar: (body: { contentType: string; sizeBytes: number }) => client.post<PresignedUpload>("/users/me/avatar/presign", { body }),
  confirmAvatar: (uploadId: string) => client.post<{ avatarUrl: string }>("/users/me/avatar/confirm", { body: { uploadId } }),
  removeAvatar: () => client.delete<null>("/users/me/avatar"),
  publicProfile: (id: string, o?: RequestOptions) => client.get<PublicProfile>(`/users/${id}`, o),
  reviews: (id: string, o?: RequestOptions) => client.list<Review>(`/users/${id}/reviews`, { ...o, query: { limit: 10 } }),
});

export const authApi = (client: ApiClient) => ({
  sendLoginOtp: (phone: string) => client.post<{ expiresIn: number; resendAfter: number }>("/auth/send-otp", { body: { phone }, auth: false }),
  sendPhoneVerification: () => client.post<{ expiresIn: number; resendAfter: number }>("/auth/verify-phone/send"),
  confirmPhone: (otp: string) => client.post<unknown>("/auth/verify-phone/confirm", { body: { otp } }),
  sessions: (signal?: AbortSignal) => client.get<SessionInfo[]>("/auth/sessions", { signal }),
  revokeSession: (id: string) => client.delete<null>(`/auth/sessions/${id}`),
  logoutAll: () => client.post<{ revokedSessions: number }>("/auth/logout-all"),
});
