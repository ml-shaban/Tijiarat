import type { Metadata } from "next";
import { Suspense } from "react";
import { Results } from "@/components/search/results";
import { ResultsSkeleton } from "@/components/search/results-skeleton";
import { parseFilters } from "@/lib/search-params";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { q } = parseFilters(await searchParams);
  // Result pages are endless combinations of filters: let crawlers follow them, not index them.
  return { title: q ? `${q} for sale` : "Search listings", robots: { index: false, follow: true } };
}

export default async function SearchPage({ searchParams }: Props) {
  const filters = parseFilters(await searchParams);
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      {/* Keyed on the filters so every new search shows the skeleton. */}
      <Suspense key={JSON.stringify(filters)} fallback={<ResultsSkeleton />}>
        <Results filters={filters} basePath="/search" title={filters.q ? `Results for “${filters.q}”` : "All listings"} />
      </Suspense>
    </div>
  );
}
