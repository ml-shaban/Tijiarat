import { userMessage } from "@tijiarat/shared/api/error";
import { conditionLabel, formatPrice } from "@tijiarat/shared/lib/format";
import { EmptyState } from "@tijiarat/shared/layout/states";
import type { Category } from "@tijiarat/shared/marketplace";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { SearchX, X } from "lucide-react";
import Link from "next/link";
import { ListingGrid } from "@/components/listings/listing-card";
import { Pagination } from "@/components/listings/pagination";
import type { SelectedLocation } from "@/lib/location-store";
import { apiQuery, POSTED, withFilters, type Filters } from "@/lib/search-params";
import { optional, publicData, visitorData } from "@/lib/server-api";
import { FilterDrawer, FilterSidebar, SortSelect } from "./filters";

const findCategory = (nodes: Category[], slug: string): Category | undefined => {
  for (const node of nodes) {
    const found = node.slug === slug ? node : findCategory(node.children, slug);
    if (found) return found;
  }
};

async function selectedLocation(filters: Filters): Promise<SelectedLocation | null> {
  const id = filters.area ?? filters.city ?? filters.province;
  if (!id) return null;
  const location = await optional(publicData.location(id));
  const type = filters.area ? "AREA" : filters.city ? "CITY" : "PROVINCE";
  const parent = type === "AREA" ? location?.path.at(-2)?.name : undefined;
  return { id, type, label: location ? [location.name, parent].filter(Boolean).join(", ") : "Selected location" };
}

export async function Results({ filters, title, basePath, fixedCategory }: { filters: Filters; title: string; basePath: string; fixedCategory?: string }) {
  // On a category page the category lives in the path, not the query string.
  const query: Filters = fixedCategory ? { ...filters, category: fixedCategory } : filters;
  const [categories, location, result] = await Promise.all([
    optional(publicData.categories()),
    selectedLocation(filters),
    visitorData.search(apiQuery(query)).then((value) => ({ value }), (error: unknown) => ({ error })),
  ]);
  const urlFilters: Filters = { ...filters, category: fixedCategory ? undefined : filters.category };

  const chips: { label: string; remove: Partial<Filters> }[] = [];
  if (filters.q) chips.push({ label: `“${filters.q}”`, remove: { q: undefined, sort: filters.sort === "relevance" ? undefined : filters.sort } });
  if (!fixedCategory && filters.category) chips.push({ label: findCategory(categories ?? [], filters.category)?.name ?? filters.category, remove: { category: undefined } });
  if (location) chips.push({ label: location.label, remove: { province: undefined, city: undefined, area: undefined } });
  if (filters.minPrice !== undefined) chips.push({ label: `From ${formatPrice(filters.minPrice)}`, remove: { minPrice: undefined } });
  if (filters.maxPrice !== undefined) chips.push({ label: `Up to ${formatPrice(filters.maxPrice)}`, remove: { maxPrice: undefined } });
  if (filters.condition) chips.push({ label: conditionLabel[filters.condition], remove: { condition: undefined } });
  if (filters.brand) chips.push({ label: filters.brand, remove: { brand: undefined } });
  if (filters.negotiable) chips.push({ label: "Negotiable", remove: { negotiable: undefined } });
  if (filters.featured) chips.push({ label: "Featured", remove: { featured: undefined } });
  if (filters.postedWithinDays) chips.push({ label: POSTED.find((p) => p.value === filters.postedWithinDays)?.label ?? `Last ${filters.postedWithinDays} days`, remove: { postedWithinDays: undefined } });

  const formProps = { filters: query, categories: categories ?? [], location, fixedCategory };
  const total = "value" in result ? result.value.meta.total : 0;

  return (
    <div className="grid gap-6 lg:grid-cols-[17rem_1fr]">
      <FilterSidebar {...formProps} />
      <section className="grid min-w-0 content-start gap-4">
        <div className="grid gap-1">
          <h1 className="font-display text-2xl font-bold">{title}</h1>
          {"value" in result && <p className="text-sm text-muted-foreground">{total.toLocaleString("en-US")} {total === 1 ? "listing" : "listings"}</p>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <FilterDrawer {...formProps} />
          <div className="ml-auto"><SortSelect filters={urlFilters} basePath={basePath} /></div>
        </div>
        {chips.length > 0 && (
          <ul className="flex flex-wrap items-center gap-2">
            {chips.map((chip) => (
              <li key={chip.label}>
                <Link href={withFilters(basePath, urlFilters, chip.remove)} className="flex h-8 items-center gap-1.5 rounded-full bg-mint px-3 text-sm text-primary-hover outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {chip.label} <X className="size-3.5" aria-hidden /><span className="sr-only">Remove filter</span>
                </Link>
              </li>
            ))}
            <li><Link href={basePath} className="px-2 text-sm font-semibold text-primary hover:underline">Clear all</Link></li>
          </ul>
        )}
        {"error" in result ? (
          <Alert>{userMessage(result.error)}</Alert>
        ) : result.value.items.length === 0 ? (
          <EmptyState icon={<SearchX />} title="No listings match" description="Try fewer filters, a wider location or a different word."
            action={<Button asChild><Link href={chips.length || filters.page ? basePath : "/categories"}>{chips.length || filters.page ? "Clear filters" : "Browse categories"}</Link></Button>} />
        ) : (
          <>
            {result.value.meta && (result.value.meta as { fuzzy?: boolean }).fuzzy && <p className="text-sm text-muted-foreground">No exact matches. Showing similar results.</p>}
            <ListingGrid listings={result.value.items} wide={false} />
            <Pagination meta={result.value.meta} href={(page) => withFilters(basePath, urlFilters, { page })} />
          </>
        )}
      </section>
    </div>
  );
}
