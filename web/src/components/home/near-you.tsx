"use client";

import { useQuery } from "@tanstack/react-query";
import { listingsApi } from "@tijiarat/shared/api/listings.api";
import { userMessage } from "@tijiarat/shared/api/error";
import { api } from "@tijiarat/shared/session/session-client";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { MapPin } from "lucide-react";
import Link from "next/link";
import { ListingGrid, ListingGridSkeleton } from "@/components/listings/listing-card";
import { LocationPicker } from "@tijiarat/shared/location/location-picker";
import { locationFilter, useLocationStore, useSelectedLocation } from "@/lib/location-store";
import { filtersToQuery } from "@/lib/search-params";

export function NearYou() {
  const location = useSelectedLocation();
  const select = useLocationStore((s) => s.select);
  const result = useQuery({
    queryKey: ["near", location?.id],
    queryFn: ({ signal }) => listingsApi(api).search({ ...locationFilter(location), sort: "popular", limit: 8 }, { auth: false, signal }),
    enabled: !!location,
  });
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-display text-2xl font-bold">{location ? `Popular near ${location.label}` : "Popular near you"}</h2>
        {location && <Link href={`/search${filtersToQuery(locationFilter(location))}`} className="text-sm font-semibold text-primary hover:underline">See all</Link>}
      </div>
      {!location ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-5">
          <p className="text-muted-foreground">Choose your city to see what is for sale around you.</p>
          <LocationPicker value={null} onSelect={select}><Button variant="outline"><MapPin aria-hidden /> Choose location</Button></LocationPicker>
        </div>
      ) : result.isLoading ? <ListingGridSkeleton count={4} />
        : result.isError ? <Alert>{userMessage(result.error)}</Alert>
        : result.data?.items.length ? <ListingGrid listings={result.data.items} />
        : <p className="rounded-xl border border-border bg-card p-5 text-muted-foreground">Nothing listed in {location.label} yet.</p>}
    </section>
  );
}
