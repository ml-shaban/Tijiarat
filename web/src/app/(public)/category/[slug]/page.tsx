import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Results } from "@/components/search/results";
import { ResultsSkeleton } from "@/components/search/results-skeleton";
import { filtersToQuery, parseFilters } from "@/lib/search-params";
import { orNotFound, publicData } from "@/lib/server-api";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const category = await orNotFound(publicData.category((await params).slug));
  const filtered = filtersToQuery(parseFilters(await searchParams)) !== "";
  const title = `${category.name} for sale in Pakistan`;
  const description = category.description ?? `Browse ${category.name.toLowerCase()} listings from sellers across Pakistan on Tijiarat.`;
  return {
    title,
    description,
    alternates: { canonical: `/category/${category.slug}` },
    openGraph: { title, description },
    ...(filtered && { robots: { index: false, follow: true } }),
  };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const category = await orNotFound(publicData.category((await params).slug));
  const filters = { ...parseFilters(await searchParams), category: undefined };
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 py-6 sm:px-6">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Link className="hover:text-foreground" href="/categories">Categories</Link>
        {category.breadcrumbs.map((crumb) => (
          <span key={crumb.id} className="flex items-center gap-2">
            <span aria-hidden>/</span>
            {crumb.id === category.id ? <span aria-current="page" className="text-foreground">{crumb.name}</span> : <Link className="hover:text-foreground" href={`/category/${crumb.slug}`}>{crumb.name}</Link>}
          </span>
        ))}
      </nav>
      {category.children.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {category.children.map((child) => (
            <li key={child.id} className="shrink-0">
              <Link href={`/category/${child.slug}`} className="flex h-10 items-center rounded-full border border-border bg-card px-4 text-sm font-medium hover:border-primary">{child.name}</Link>
            </li>
          ))}
        </ul>
      )}
      <Suspense key={JSON.stringify(filters)} fallback={<ResultsSkeleton />}>
        <Results filters={filters} basePath={`/category/${category.slug}`} fixedCategory={category.slug} title={category.name} />
      </Suspense>
    </div>
  );
}
