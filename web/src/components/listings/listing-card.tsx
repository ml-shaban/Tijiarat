import { conditionLabel, formatPrice, placeLabel, timeAgo } from "@tijiarat/shared/lib/format";
import type { ListingCard as Listing } from "@tijiarat/shared/marketplace";
import { Badge } from "@tijiarat/shared/ui/badge";
import { Skeleton } from "@tijiarat/shared/ui/skeleton";
import { ImageOff } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { FavoriteButton } from "./favorite-button";

export function ListingCard({ listing, priority }: { listing: Listing; priority?: boolean }) {
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-card transition-shadow hover:shadow-popover">
      <Link href={`/listing/${listing.slug}`} className="flex flex-1 flex-col outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <div className="relative aspect-[4/3] bg-muted">
          {listing.coverImage ? (
            <Image src={listing.coverImage} alt="" fill priority={priority} sizes="(min-width: 1024px) 270px, (min-width: 640px) 33vw, 50vw" className="object-cover" />
          ) : (
            <span className="grid size-full place-items-center text-muted-foreground"><ImageOff className="size-6" aria-label="No photo" /></span>
          )}
          {listing.featured && <Badge className="absolute left-2 top-2 bg-primary text-primary-foreground">Featured</Badge>}
          {listing.status === "SOLD" && <Badge className="absolute bottom-2 left-2 bg-charcoal text-white">Sold</Badge>}
        </div>
        <div className="flex flex-1 flex-col gap-1 p-3">
          <p className="font-display text-lg font-bold leading-tight">{formatPrice(listing.price, listing.currency)}</p>
          <h3 className="line-clamp-2 text-sm">{listing.title}</h3>
          <div className="mt-auto grid gap-0.5 pt-2 text-xs text-muted-foreground">
            <p className="truncate">{placeLabel(listing.location)}</p>
            <p className="flex justify-between gap-2">
              <time dateTime={listing.publishedAt ?? listing.createdAt} suppressHydrationWarning>{timeAgo(listing.publishedAt ?? listing.createdAt)}</time>
              {listing.condition && <span>{conditionLabel[listing.condition]}</span>}
            </p>
          </div>
        </div>
      </Link>
      <FavoriteButton listingId={listing.id} className="absolute right-2 top-2" />
    </article>
  );
}

const grid = "grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4";

export function ListingGrid({ listings, wide = true }: { listings: Listing[]; wide?: boolean }) {
  return (
    <ul className={wide ? `${grid} lg:grid-cols-4` : `${grid} xl:grid-cols-4`}>
      {listings.map((listing, index) => <li key={listing.id} className="grid"><ListingCard listing={listing} priority={index < 2} /></li>)}
    </ul>
  );
}

export const ListingGridSkeleton = ({ count = 8 }: { count?: number }) => (
  <div className={`${grid} lg:grid-cols-4`}>
    {Array.from({ length: count }, (_, i) => <Skeleton key={i} className="aspect-[3/4]" />)}
  </div>
);
