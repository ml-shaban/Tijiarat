import type { Category, CategoryAttribute, CategoryDetail, Location, LocationMatch, LocationWithPath } from "../types/marketplace";
import type { ApiClient, RequestOptions } from "./client";

type Options = Pick<RequestOptions, "signal" | "next">;

export const catalogApi = (client: ApiClient) => ({
  categories: (o?: Options) => client.get<Category[]>("/categories", { ...o, auth: false }),
  category: (slug: string, o?: Options) => client.get<CategoryDetail>(`/categories/${encodeURIComponent(slug)}`, { ...o, auth: false }),
  attributes: (categoryId: string, o?: Options) => client.get<CategoryAttribute[]>(`/categories/${categoryId}/attributes`, { ...o, auth: false }),
  /** Provinces when `parentId` is omitted, otherwise its cities or areas. */
  locations: (parentId?: string, o?: Options) => client.get<Location[]>("/locations", { ...o, auth: false, query: { parentId } }),
  location: (id: string, o?: Options) => client.get<LocationWithPath>(`/locations/${id}`, { ...o, auth: false }),
  searchLocations: (q: string, o?: Options) => client.get<LocationMatch[]>("/locations/search", { ...o, auth: false, query: { q } }),
});
