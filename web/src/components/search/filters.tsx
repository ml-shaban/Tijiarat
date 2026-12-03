"use client";

import type { Category } from "@tijiarat/shared/marketplace";
import { Button } from "@tijiarat/shared/ui/button";
import { Field } from "@tijiarat/shared/ui/field";
import { Input } from "@tijiarat/shared/ui/input";
import { Select } from "@tijiarat/shared/ui/select";
import { Sheet, SheetContent, SheetTrigger } from "@tijiarat/shared/ui/sheet";
import { MapPin, SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LocationPicker } from "@tijiarat/shared/location/location-picker";
import { locationFilter, type SelectedLocation } from "@/lib/location-store";
import { POSTED, SORTS, withFilters, type Filters } from "@/lib/search-params";

interface Props {
  filters: Filters;
  categories: Category[];
  location: SelectedLocation | null;
  /** Set on a category page, where the category comes from the path. */
  fixedCategory?: string;
}

const flatten = (nodes: Category[], depth = 0): { slug: string; label: string }[] =>
  nodes.flatMap((n) => [{ slug: n.slug, label: `${"   ".repeat(depth)}${n.name}` }, ...flatten(n.children, depth + 1)]);

function FilterForm({ filters, categories, location, fixedCategory, onDone }: Props & { onDone?: () => void }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Filters>(filters);
  const [place, setPlace] = useState(location);
  const set = (change: Partial<Filters>) => setDraft((d) => ({ ...d, ...change }));
  const price = (value: string) => (value === "" ? undefined : Number(value));

  function apply(event: React.FormEvent) {
    event.preventDefault();
    const category = fixedCategory ? undefined : draft.category;
    // Choosing a different category on a category page moves to the general search.
    const leaving = fixedCategory && draft.category !== fixedCategory;
    const base = fixedCategory && !leaving ? `/category/${fixedCategory}` : "/search";
    router.push(withFilters(base, {}, { ...draft, page: undefined, category: leaving ? draft.category : category, ...locationFilter(place) }));
    onDone?.();
  }

  return (
    <form onSubmit={apply} className="grid gap-4">
      <Field label="Category">{(p) => (
        <Select {...p} value={draft.category ?? ""} onChange={(e) => set({ category: e.target.value || undefined })}>
          <option value="">All categories</option>
          {flatten(categories).map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
        </Select>
      )}</Field>
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">Location</span>
        <LocationPicker value={place} onSelect={setPlace}>
          <Button variant="outline" className="h-11 justify-start"><MapPin aria-hidden /> <span className="truncate">{place?.label ?? "All Pakistan"}</span></Button>
        </LocationPicker>
      </div>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Price (Rs)</legend>
        <div className="grid grid-cols-2 gap-2">
          <Input type="number" inputMode="numeric" min={0} aria-label="Minimum price" placeholder="Min" value={draft.minPrice ?? ""} onChange={(e) => set({ minPrice: price(e.target.value) })} />
          <Input type="number" inputMode="numeric" min={0} aria-label="Maximum price" placeholder="Max" value={draft.maxPrice ?? ""} onChange={(e) => set({ maxPrice: price(e.target.value) })} />
        </div>
      </fieldset>
      <Field label="Condition">{(p) => (
        <Select {...p} value={draft.condition ?? ""} onChange={(e) => set({ condition: (e.target.value || undefined) as Filters["condition"] })}>
          <option value="">Any condition</option><option value="NEW">New</option><option value="USED">Used</option><option value="REFURBISHED">Refurbished</option>
        </Select>
      )}</Field>
      <Field label="Brand">{(p) => <Input {...p} maxLength={60} value={draft.brand ?? ""} onChange={(e) => set({ brand: e.target.value || undefined })} placeholder="Any brand" />}</Field>
      <Field label="Date posted">{(p) => (
        <Select {...p} value={draft.postedWithinDays ?? ""} onChange={(e) => set({ postedWithinDays: e.target.value ? Number(e.target.value) : undefined })}>
          <option value="">Any time</option>{POSTED.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      )}</Field>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={!!draft.negotiable} onChange={(e) => set({ negotiable: e.target.checked || undefined })} /> Price is negotiable
      </label>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={!!draft.featured} onChange={(e) => set({ featured: e.target.checked || undefined })} /> Featured only
      </label>
      <Button type="submit" size="lg">Apply filters</Button>
    </form>
  );
}

export function FilterSidebar(props: Props) {
  return (
    <aside className="hidden self-start rounded-xl border border-border bg-card p-4 lg:block" aria-label="Filters">
      <FilterForm key={JSON.stringify(props.filters)} {...props} />
    </aside>
  );
}

export function FilterDrawer(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild><Button variant="outline" className="h-11 lg:hidden"><SlidersHorizontal aria-hidden /> Filters</Button></SheetTrigger>
      <SheetContent title="Filters"><FilterForm {...props} onDone={() => setOpen(false)} /></SheetContent>
    </Sheet>
  );
}

export function SortSelect({ filters, basePath }: { filters: Filters; basePath: string }) {
  const router = useRouter();
  const fallback = filters.q ? "relevance" : "recent";
  return (
    <Select aria-label="Sort by" className="w-auto" value={filters.sort ?? fallback} onChange={(e) => router.push(withFilters(basePath, filters, { sort: e.target.value as Filters["sort"] }))}>
      {SORTS.filter((s) => filters.q || s.value !== "relevance").map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
    </Select>
  );
}
