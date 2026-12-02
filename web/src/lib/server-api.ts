import { createApiClient } from "@tijiarat/shared/api/client";
import { ApiError } from "@tijiarat/shared/api/error";
import { catalogApi } from "@tijiarat/shared/api/catalog.api";
import { listingsApi } from "@tijiarat/shared/api/listings.api";
import { usersApi } from "@tijiarat/shared/api/users.api";
import { config } from "@tijiarat/shared/config";
import { cookieSettings } from "@tijiarat/shared/server/scopes";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";

const baseUrl = process.env.API_INTERNAL_URL || config.apiUrl;

const shared = createApiClient({ baseUrl });

/** Data that is the same for everyone. Cached so page views don't count against the API's per-IP limit. */
export const publicData = {
  categories: cache(() => catalogApi(shared).categories({ next: { revalidate: 60 } })),
  category: cache((slug: string) => catalogApi(shared).category(slug, { next: { revalidate: 60 } })),
  attributes: (categoryId: string) => catalogApi(shared).attributes(categoryId, { next: { revalidate: 300 } }),
  locations: (parentId?: string) => catalogApi(shared).locations(parentId, { next: { revalidate: 3600 } }),
  location: (id: string) => catalogApi(shared).location(id, { next: { revalidate: 3600 } }),
  search: (query: Record<string, string | number | boolean>) => listingsApi(shared).search(query, { auth: false, next: { revalidate: 60 } }),
};

/**
 * Per-visitor requests: never cached, and carrying the visitor's address so the API rate-limits and
 * counts views per person instead of per web server.
 */
async function visitor() {
  const incoming = await headers();
  const forwarded: Record<string, string> = {};
  for (const name of ["x-forwarded-for", "user-agent"]) {
    const value = incoming.get(name);
    if (value) forwarded[name] = value;
  }
  const client = createApiClient({ baseUrl, fetch: (input, init) => fetch(input, { ...init, cache: "no-store", headers: { ...forwarded, ...(init?.headers as Record<string, string>) } }) });
  return { client, forwarded };
}

export const visitorData = {
  listing: cache(async (idOrSlug: string) => listingsApi((await visitor()).client).get(idOrSlug, { auth: false })),
  /** Signed-in searches carry the token so they appear in the person's recent searches. */
  async search(query: Record<string, string | number | boolean>) {
    const { client } = await visitor();
    const token = (await cookies()).get(cookieSettings("public").accessName)?.value;
    if (token) {
      try {
        return await listingsApi(client).search(query, { auth: false, headers: { Authorization: `Bearer ${token}` } });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) throw error;
      }
    }
    return listingsApi(client).search(query, { auth: false });
  },
  sellerListings: async (sellerId: string, page: number, limit: number) => listingsApi((await visitor()).client).bySeller(sellerId, { page, limit }, { auth: false }),
  profile: cache(async (id: string) => usersApi((await visitor()).client).publicProfile(id, { auth: false })),
  reviews: async (id: string) => usersApi((await visitor()).client).reviews(id, { auth: false }),
};

/** Turns the API's "no such thing" into the 404 page. A malformed id answers 400. */
export async function orNotFound<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) notFound();
    throw error;
  }
}

/** For page sections that are nice to have: a failure hides the section instead of the page. */
export const optional = <T>(request: Promise<T>): Promise<T | null> => request.catch(() => null);
