import { config } from "@tijiarat/shared/config";
import type { ListingCard } from "@tijiarat/shared/marketplace";
import { Button } from "@tijiarat/shared/ui/button";
import { Heart, MapPin, MessageSquare, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NearYou } from "@/components/home/near-you";
import { ListingGrid } from "@/components/listings/listing-card";
import { SearchBar } from "@/components/search/search-bar";
import { site } from "@/config/site";
import { CategoryIcon, countLabel } from "@/lib/category-icons";
import { optional, publicData } from "@/lib/server-api";

export const metadata: Metadata = { alternates: { canonical: "/" } };
// Rendered per request from short-lived cached API data, so the build never needs a running API.
export const dynamic = "force-dynamic";

function Row({ title, href, listings, empty }: { title: string; href: string; listings: ListingCard[] | undefined; empty: string }) {
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-display text-2xl font-bold">{title}</h2>
        {!!listings?.length && <Link href={href} className="text-sm font-semibold text-primary hover:underline">See all</Link>}
      </div>
      {listings?.length ? <ListingGrid listings={listings} />
        : <p className="rounded-xl border border-border bg-card p-5 text-muted-foreground">{listings ? empty : "Listings couldn't be loaded just now. Refresh to try again."}</p>}
    </section>
  );
}

const reasons = [
  { icon: MessageSquare, title: "Talk to sellers directly", text: "Send a message or ask for a phone number and agree the deal between you." },
  { icon: MapPin, title: "Search close to home", text: "Narrow any search to your province, city or neighbourhood." },
  { icon: ShieldCheck, title: "Reviewed and reportable", text: "Listings can be checked by our moderators, and anyone signed in can report one." },
  { icon: Heart, title: "Keep track", text: "Save the items you like and come back to them on any device." },
];

async function cities() {
  const provinces = await publicData.locations();
  const lists = await Promise.all(provinces.map((p) => publicData.locations(p.id)));
  const wanted = ["karachi", "lahore", "islamabad", "rawalpindi", "faisalabad", "multan", "peshawar", "quetta", "hyderabad", "sialkot", "gujranwala", "abbottabad"];
  const all = lists.flat();
  const major = wanted.flatMap((slug) => all.find((c) => c.slug === slug) ?? []);
  return major.length ? major : all.slice(0, 12);
}

export default async function Home() {
  const [categories, featured, fresh, popular, cityList] = await Promise.all([
    optional(publicData.categories()),
    optional(publicData.search({ featured: true, limit: 4, sort: "recent" })),
    optional(publicData.search({ sort: "recent", limit: 24 })),
    optional(publicData.search({ sort: "popular", limit: 8 })),
    optional(cities()),
  ]);
  // The API puts featured listings first even in "recent" order, so "Recently added" re-sorts strictly by date.
  // "Fresh recommendations" is the most viewed listings.
  const recent = fresh && [...fresh.items].sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "")).slice(0, 8);
  const recommended = popular?.items;
  const top = categories && [...categories].sort((a, b) => b.listingCount - a.listingCount || a.sortOrder - b.sortOrder);

  return (
    <>
      <section className="relative isolate bg-primary text-primary-foreground">
        <div className="absolute inset-0 -z-10 overflow-hidden" aria-hidden>
          <span lang="ur" dir="rtl" className="font-urdu pointer-events-none absolute -right-6 top-1/2 -translate-y-1/2 select-none text-[9rem] leading-[2] text-white/[0.07] sm:text-[15rem] lg:text-[20rem]">تجارت</span>
        </div>
        <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-14 sm:px-6 sm:py-20">
          <h1 className="max-w-2xl font-display text-4xl font-bold leading-[1.08] tracking-tight sm:text-6xl">{site.tagline}</h1>
          <p className="max-w-xl text-lg text-white/85">{site.description}</p>
          <Suspense><SearchBar large className="max-w-2xl" /></Suspense>
          {!!top?.length && (
            <ul className="flex flex-wrap gap-2" aria-label="Popular category shortcuts">
              {top.slice(0, 5).map((c) => <li key={c.id}><Link href={`/category/${c.slug}`} className="flex h-9 items-center rounded-full border border-white/30 px-4 text-sm hover:bg-white/10">{c.name}</Link></li>)}
            </ul>
          )}
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-6xl gap-12 px-4 py-10 sm:px-6">
        {!!top?.length && (
          <section className="grid gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="font-display text-2xl font-bold">Popular categories</h2>
              <Link href="/categories" className="text-sm font-semibold text-primary hover:underline">All categories</Link>
            </div>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {top.slice(0, 12).map((c) => (
                <li key={c.id} className="grid">
                  <Link href={`/category/${c.slug}`} className="grid justify-items-center gap-2 rounded-xl border border-border bg-card p-4 text-center outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="grid size-12 place-items-center rounded-full bg-mint text-primary-hover"><CategoryIcon category={c} className="size-6" /></span>
                    <span className="text-sm font-semibold leading-tight">{c.name}</span>
                    <span className="text-xs text-muted-foreground">{countLabel(c.listingCount)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {!!featured?.items.length && <Row title="Featured listings" href="/search?featured=true" listings={featured.items} empty="" />}
        <Row title="Fresh recommendations" href="/search?sort=popular" listings={recommended} empty="No listings yet. Yours could be the first." />
        <Row title="Recently added" href="/search?sort=recent" listings={recent ?? undefined} empty="Nothing has been posted yet." />
        <NearYou />
        {!!cityList?.length && (
          <section className="grid gap-4">
            <h2 className="font-display text-2xl font-bold">Explore by city</h2>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {cityList.map((city) => <li key={city.id}><Link href={`/search?city=${city.id}`} className="flex min-h-12 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium hover:border-primary"><MapPin className="size-4 text-primary" aria-hidden />{city.name}</Link></li>)}
            </ul>
          </section>
        )}
        <section className="grid gap-5">
          <h2 className="font-display text-2xl font-bold">Why Tijiarat?</h2>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {reasons.map(({ icon: Icon, title, text }) => (
              <li key={title} className="grid content-start gap-2 border-t-2 border-primary pt-4">
                <Icon className="size-5 text-primary" aria-hidden />
                <h3 className="font-semibold">{title}</h3>
                <p className="text-sm text-muted-foreground">{text}</p>
              </li>
            ))}
          </ul>
        </section>
        <section className="flex flex-wrap items-center justify-between gap-5 rounded-2xl bg-charcoal p-6 text-white sm:p-10">
          <div className="grid gap-2">
            <h2 className="font-display text-2xl font-bold">Sell on Tijiarat</h2>
            <p className="max-w-md text-white/80">Have something you no longer use? List it and reach buyers in your city.</p>
          </div>
          <Button asChild size="lg" variant="mint"><a href={config.urls.seller}>Start selling</a></Button>
        </section>
      </div>
    </>
  );
}
