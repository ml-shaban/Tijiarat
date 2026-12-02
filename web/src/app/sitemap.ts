import { config } from "@tijiarat/shared/config";
import type { Category } from "@tijiarat/shared/marketplace";
import type { MetadataRoute } from "next";
import { optional, publicData } from "@/lib/server-api";

export const dynamic = "force-dynamic";

const PAGES = 20; // newest 1,000 listings (50 per API page)

const slugs = (nodes: Category[]): string[] => nodes.flatMap((n) => [n.slug, ...slugs(n.children)]);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const url = (path: string) => `${config.urls.web}${path}`;
  const entries: MetadataRoute.Sitemap = [{ url: url("/"), changeFrequency: "daily", priority: 1 }, { url: url("/categories"), changeFrequency: "weekly" }];
  const categories = await optional(publicData.categories());
  for (const slug of slugs(categories ?? [])) entries.push({ url: url(`/category/${slug}`), changeFrequency: "daily" });
  for (let page = 1; page <= PAGES; page++) {
    const result = await optional(publicData.search({ sort: "recent", limit: 50, page }));
    for (const l of result?.items ?? []) entries.push({ url: url(`/listing/${l.slug}`), lastModified: l.publishedAt ?? l.createdAt });
    if (!result || page >= result.meta.totalPages) break;
  }
  return entries;
}
