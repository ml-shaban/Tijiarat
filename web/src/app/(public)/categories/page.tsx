import { EmptyState } from "@tijiarat/shared/layout/states";
import type { Metadata } from "next";
import Link from "next/link";
import { CategoryIcon, countLabel } from "@/lib/category-icons";
import { publicData } from "@/lib/server-api";

export const metadata: Metadata = { title: "All categories", description: "Browse every category of items for sale on Tijiarat.", alternates: { canonical: "/categories" } };
export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  const categories = await publicData.categories();
  if (!categories.length) return <EmptyState title="No categories yet" description="Categories appear here once the marketplace team adds them." />;
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 sm:px-6">
      <h1 className="font-display text-3xl font-bold">All categories</h1>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {categories.map((category) => (
          <li key={category.id} className="grid content-start gap-3 rounded-xl border border-border bg-card p-4">
            <Link href={`/category/${category.slug}`} className="flex items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="grid size-11 place-items-center rounded-lg bg-mint text-primary-hover"><CategoryIcon category={category} className="size-5" /></span>
              <span>
                <span className="block font-display font-semibold">{category.name}</span>
                <span className="block text-sm text-muted-foreground">{countLabel(category.listingCount)}</span>
              </span>
            </Link>
            {category.children.length > 0 && (
              <ul className="grid gap-1 border-t border-border pt-3">
                {category.children.map((child) => (
                  <li key={child.id}>
                    <Link href={`/category/${child.slug}`} className="flex min-h-8 items-center justify-between gap-3 rounded text-sm hover:text-primary">
                      <span>{child.name}</span><span className="text-xs text-muted-foreground">{countLabel(child.listingCount)}</span>
                    </Link>
                    {child.children.length > 0 && (
                      <ul className="ml-3 border-l border-border pl-3">
                        {child.children.map((leaf) => <li key={leaf.id}><Link href={`/category/${leaf.slug}`} className="flex min-h-8 items-center text-sm text-muted-foreground hover:text-primary">{leaf.name}</Link></li>)}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
