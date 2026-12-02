export const SEARCH_PROVIDER = Symbol('SEARCH_PROVIDER');

export type SearchSort = 'relevance' | 'recent' | 'price_asc' | 'price_desc' | 'popular';

/** Normalised, already-validated search input. Category/location ids are resolved by SearchService. */
export interface SearchParams {
  text?: string;
  categoryId?: string; // includes all descendants
  provinceId?: string;
  cityId?: string;
  areaId?: string;
  minPrice?: number;
  maxPrice?: number;
  condition?: string;
  brand?: string;
  negotiable?: boolean;
  featured?: boolean;
  postedWithinDays?: number;
  sort: SearchSort;
  offset: number;
  limit: number;
}

export interface SearchHits {
  ids: string[]; // in final display order
  total: number;
  /** true when the text matched nothing exactly and typo-tolerant matching was used instead */
  fuzzy: boolean;
}

/**
 * Swap point for a dedicated engine (Meilisearch, OpenSearch...). Implementations return ids only;
 * SearchService loads the cards from PostgreSQL, so the database stays the source of truth.
 */
export interface SearchProvider {
  search(params: SearchParams): Promise<SearchHits>;
  /** Listing titles containing the (already normalised) prefix, best first. */
  suggestTitles(prefix: string, limit: number): Promise<string[]>;
}
