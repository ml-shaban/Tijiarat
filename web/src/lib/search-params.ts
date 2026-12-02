import type { ListingCondition, SearchSort } from "@tijiarat/shared/marketplace";

export const PAGE_SIZE = 24;
export const SORTS: { value: SearchSort; label: string }[] = [
  { value: "relevance", label: "Most relevant" },
  { value: "recent", label: "Recently posted" },
  { value: "price_asc", label: "Lowest price" },
  { value: "price_desc", label: "Highest price" },
  { value: "popular", label: "Most viewed" },
];
export const POSTED = [
  { value: 1, label: "Last 24 hours" },
  { value: 7, label: "Last 7 days" },
  { value: 30, label: "Last 30 days" },
];
const CONDITIONS: ListingCondition[] = ["NEW", "USED", "REFURBISHED"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PRICE = 9_999_999_999;

export interface Filters {
  q?: string;
  category?: string;
  province?: string;
  city?: string;
  area?: string;
  minPrice?: number;
  maxPrice?: number;
  condition?: ListingCondition;
  brand?: string;
  negotiable?: boolean;
  featured?: boolean;
  postedWithinDays?: number;
  sort?: SearchSort;
  page?: number;
}

type Raw = Record<string, string | string[] | undefined>;

/** Reads filters from a URL, silently dropping anything the API would reject, so a mangled shared link still works. */
export function parseFilters(raw: Raw): Filters {
  const text = (key: string, max: number) => {
    const value = [raw[key]].flat()[0]?.trim().slice(0, max);
    return value || undefined;
  };
  const number = (key: string, min: number, max: number) => {
    const value = text(key, 20);
    const parsed = value === undefined ? NaN : Number(value);
    return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : undefined;
  };
  const id = (key: string) => {
    const value = text(key, 36);
    return value && UUID.test(value) ? value : undefined;
  };
  let minPrice = number("minPrice", 0, MAX_PRICE);
  let maxPrice = number("maxPrice", 0, MAX_PRICE);
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) [minPrice, maxPrice] = [maxPrice, minPrice];
  const days = number("postedWithinDays", 1, 365);
  const page = number("page", 1, 10_000);
  const category = text("category", 100);
  const area = id("area");
  const city = area ? undefined : id("city");
  return clean({
    q: text("q", 100),
    category: category && /^[a-z0-9-]+$/i.test(category) ? category : undefined,
    area,
    city,
    province: area || city ? undefined : id("province"),
    minPrice,
    maxPrice,
    condition: CONDITIONS.find((c) => c === text("condition", 20)),
    brand: text("brand", 60),
    negotiable: text("negotiable", 5) === "true" ? true : undefined,
    featured: text("featured", 5) === "true" ? true : undefined,
    postedWithinDays: days === undefined ? undefined : Math.floor(days),
    sort: SORTS.find((s) => s.value === text("sort", 20))?.value,
    page: page && page > 1 ? Math.floor(page) : undefined,
  });
}

const clean = (filters: Filters): Filters => Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined)) as Filters;

export function filtersToQuery(filters: Filters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === "" || value === false || (key === "page" && value === 1)) continue;
    params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Any filter change goes back to the first page. */
export const withFilters = (basePath: string, filters: Filters, change: Partial<Filters>) =>
  `${basePath}${filtersToQuery(clean({ ...filters, page: undefined, ...change }))}`;

export const apiQuery = (filters: Filters) => ({ ...filters, page: filters.page ?? 1, limit: PAGE_SIZE }) as Record<string, string | number | boolean>;
