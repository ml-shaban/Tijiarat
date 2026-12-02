import type { ListingCard, ReportReason, ReportTargetType } from "../types/marketplace";
import type { ApiClient } from "./client";

export const engagementApi = (client: ApiClient) => ({
  favorites: (page: number, signal?: AbortSignal) => client.list<ListingCard>("/favorites", { query: { page, limit: 24 }, signal }),
  checkFavorites: (ids: string[]) => client.get<Record<string, boolean>>("/favorites/check", { query: { ids: ids.join(",") } }),
  addFavorite: (id: string) => client.post<{ favorited: boolean; favoriteCount: number }>(`/favorites/${id}`),
  removeFavorite: (id: string) => client.delete<{ favorited: boolean; favoriteCount: number }>(`/favorites/${id}`),
  startConversation: (body: { listingId: string; body: string; clientMessageId: string }) => client.post<unknown>("/conversations", { body }),
  report: (body: { targetType: ReportTargetType; targetId: string; reason: ReportReason; details?: string }) => client.post<unknown>("/reports", { body }),
});
