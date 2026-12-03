"use client";

import { useQuery } from "@tanstack/react-query";
import { formatPrice } from "@tijiarat/shared/lib/format";
import type { OwnerListingCard, SellerSummary } from "@tijiarat/shared/marketplace";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Card, CardContent } from "@tijiarat/shared/ui/card";
import Link from "next/link";
import { Thumb } from "@/components/listings/thumb";
import { listings } from "@/lib/api";

export function useSellerSummary() {
  const user = useSession((s) => s.user);
  return useQuery({ queryKey: ["seller-summary", user?.id], queryFn: ({ signal }) => listings.summary(signal) });
}

export function StatTiles({ summary }: { summary: SellerSummary }) {
  const tiles = [
    { label: "Total listings", value: summary.total, href: "/listings" },
    { label: "Active", value: summary.byStatus.ACTIVE, href: "/listings?status=ACTIVE" },
    { label: "Pending", value: summary.byStatus.PENDING_REVIEW, href: "/listings?status=PENDING_REVIEW" },
    { label: "Rejected", value: summary.byStatus.REJECTED, href: "/listings?status=REJECTED" },
    { label: "Sold", value: summary.byStatus.SOLD, href: "/listings?status=SOLD" },
    { label: "Total views", value: summary.views, href: "/analytics" },
    { label: "Total favorites", value: summary.favorites, href: "/analytics" },
  ];
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
      {tiles.map((t) => (
        <li key={t.label} className="grid">
          <Link href={t.href} className="grid content-between gap-1 rounded-xl border border-border bg-card p-4 shadow-card outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring">
            <span className="text-xs text-muted-foreground">{t.label}</span>
            <span className="font-display text-2xl font-bold">{t.value.toLocaleString("en-US")}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function TopListings({ title, items, measure, empty }: { title: string; items: OwnerListingCard[]; measure: "views" | "favorites"; empty: string }) {
  return (
    <Card>
      <CardContent className="grid content-start gap-3">
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        {!items.length ? <p className="text-sm text-muted-foreground">{empty}</p> : (
          <ol className="grid">
            {items.map((l) => (
              <li key={l.id} className="border-b border-border last:border-0">
                <Link href={`/listings/${l.id}`} className="flex items-center gap-3 py-2 hover:text-primary">
                  <Thumb src={l.coverImage} className="size-11" />
                  <span className="grid min-w-0 flex-1"><span className="truncate text-sm font-semibold">{l.title}</span><span className="text-xs text-muted-foreground">{formatPrice(l.price, l.currency)}</span></span>
                  <span className="text-sm font-semibold tabular-nums">{l[measure].toLocaleString("en-US")}<span className="sr-only"> {measure}</span></span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
