"use client";

import { config } from "@tijiarat/shared/config";
import { Logo } from "@tijiarat/shared/layout/logo";
import { UserMenu } from "@tijiarat/shared/layout/user-menu";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Button } from "@tijiarat/shared/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@tijiarat/shared/ui/sheet";
import { Skeleton } from "@tijiarat/shared/ui/skeleton";
import { Heart, MapPin, Menu, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { LocationPicker } from "@tijiarat/shared/location/location-picker";
import { SearchBar } from "@/components/search/search-bar";
import { locationFilter, useLocationStore, useSelectedLocation, type SelectedLocation } from "@/lib/location-store";
import { filtersToQuery, parseFilters } from "@/lib/search-params";

export interface HeaderCategory {
  id: string;
  name: string;
  slug: string;
}

function LocationButton() {
  const location = useSelectedLocation();
  const select = useLocationStore((s) => s.select);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  function choose(next: SelectedLocation | null) {
    select(next);
    // On result pages the location is part of the URL, so move the results with it.
    if (pathname === "/search" || pathname.startsWith("/category/")) {
      const filters = parseFilters(Object.fromEntries(params));
      router.push(`${pathname}${filtersToQuery({ ...filters, page: undefined, ...locationFilter(next) })}`);
    }
  }

  return (
    <LocationPicker value={location} onSelect={choose}>
      <Button variant="outline" className="h-11 max-w-40 shrink-0 px-3 sm:max-w-52" aria-label={`Location: ${location?.label ?? "All Pakistan"}`}>
        <MapPin className="text-primary" aria-hidden /><span className="truncate">{location?.label ?? "All Pakistan"}</span>
      </Button>
    </LocationPicker>
  );
}

function MobileMenu({ categories }: { categories: HeaderCategory[] }) {
  const [open, setOpen] = useState(false);
  const status = useSession((s) => s.status);
  const item = "flex min-h-11 items-center rounded-lg px-3 text-sm font-medium hover:bg-muted";
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild><Button variant="ghost" size="icon" className="md:hidden" aria-label="Open menu"><Menu aria-hidden /></Button></SheetTrigger>
      <SheetContent title="Menu">
        <nav className="grid" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}>
          {status === "anonymous" && <><Link className={item} href="/login">Sign in</Link><Link className={item} href="/register">Register</Link></>}
          {status === "authenticated" && <Link className={item} href="/account">My account</Link>}
          <Link className={item} href="/account/favorites">Favorites</Link>
          <Link className={item} href="/categories">All categories</Link>
          {categories.map((c) => <Link key={c.id} className={`${item} pl-6 font-normal`} href={`/category/${c.slug}`}>{c.name}</Link>)}
        </nav>
      </SheetContent>
    </Sheet>
  );
}

export function SiteHeader({ categories }: { categories: HeaderCategory[] }) {
  const status = useSession((s) => s.status);
  const home = usePathname() === "/";
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 gap-y-2 px-4 py-2.5 sm:gap-x-3 sm:px-6 md:flex-nowrap">
        <MobileMenu categories={categories} />
        <Link href="/" aria-label="Tijiarat home" className="mr-auto rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Logo />
        </Link>
        {/* The home page has its own large search in the hero. */}
        <div className={`order-last flex w-full items-center gap-2 md:order-none md:w-auto md:flex-1 ${home ? "md:justify-end" : ""}`}>
          <Suspense fallback={<Skeleton className="h-11 w-full" />}>
            <LocationButton />
            {!home && <SearchBar className="min-w-0 flex-1" />}
          </Suspense>
        </div>
        <Button asChild variant="ghost" size="icon" className="hidden md:inline-flex"><Link href="/account/favorites" aria-label="Favorites"><Heart aria-hidden /></Link></Button>
        {status === "loading" ? (
          <Skeleton className="h-9 w-20" />
        ) : status === "authenticated" ? (
          <UserMenu accountHref="/account" signOutTo="/" />
        ) : (
          <>
            <Button asChild variant="ghost" className="hidden sm:inline-flex"><Link href="/login">Sign in</Link></Button>
            <Button asChild variant="ghost" className="hidden lg:inline-flex"><Link href="/register">Register</Link></Button>
          </>
        )}
        <Button asChild><a href={config.urls.seller}><Plus aria-hidden /> Sell</a></Button>
      </div>
      <nav aria-label="Categories" className="mx-auto hidden max-w-6xl gap-5 overflow-x-auto px-6 pb-2 text-sm md:flex">
        <Link href="/categories" className="shrink-0 font-semibold hover:text-primary">All categories</Link>
        {categories.map((c) => <Link key={c.id} href={`/category/${c.slug}`} className="shrink-0 text-muted-foreground hover:text-primary">{c.name}</Link>)}
      </nav>
    </header>
  );
}
