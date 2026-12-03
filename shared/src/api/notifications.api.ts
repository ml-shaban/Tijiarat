import type { AppNotification, NotificationPreferences } from "../types/marketplace";
import type { ApiClient } from "./client";

export const notificationsApi = (client: ApiClient) => ({
  list: (query: { page: number; limit: number; unread?: boolean }, signal?: AbortSignal) => client.list<AppNotification>("/notifications", { query: { ...query, unread: query.unread || undefined }, signal }),
  unreadCount: (signal?: AbortSignal) => client.get<{ unread: number }>("/notifications/unread-count", { signal }),
  markRead: (id: string) => client.post<{ unread: number }>(`/notifications/${id}/read`),
  markAllRead: () => client.post<{ unread: number }>("/notifications/read-all"),
  remove: (id: string) => client.delete<null>(`/notifications/${id}`),
  preferences: (signal?: AbortSignal) => client.get<NotificationPreferences>("/notifications/preferences", { signal }),
  updatePreferences: (body: Partial<Pick<NotificationPreferences, "push" | "email" | "mutedTypes">>) => client.put<NotificationPreferences>("/notifications/preferences", { body }),
});
