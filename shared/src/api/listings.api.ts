import type { ListingCard, ListingDetail } from "../types/marketplace";
import type { ApiClient, Query, RequestOptions } from "./client";

export const listingsApi = (client: ApiClient) => ({
  search: (query: Query, o?: RequestOptions) => client.list<ListingCard>("/search", { ...o, query }),
  get: (idOrSlug: string, o?: RequestOptions) => client.get<ListingDetail>(`/listings/${encodeURIComponent(idOrSlug)}`, o),
  bySeller: (sellerId: string, query: Query, o?: RequestOptions) => client.list<ListingCard>(`/users/${sellerId}/listings`, { ...o, query }),
  mine: (query: Query, signal?: AbortSignal) => client.list<ListingCard>("/listings/mine", { query, signal }),
  suggestions: (q: string, signal?: AbortSignal) => client.get<{ suggestions: string[] }>("/search/suggestions", { query: { q }, signal, auth: false }),
  trending: (signal?: AbortSignal) => client.get<{ query: string; searches: number }[]>("/search/trending", { query: { limit: 8 }, signal, auth: false }),
  history: (signal?: AbortSignal) => client.get<{ query: string; searchedAt: string }[]>("/search/history", { query: { limit: 5 }, signal }),
  clearHistory: () => client.delete<{ deleted: number }>("/search/history"),
});
