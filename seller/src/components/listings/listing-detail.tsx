"use client";

import { useQuery } from "@tanstack/react-query";
import { catalogApi } from "@tijiarat/shared/api/catalog.api";
import { userMessage } from "@tijiarat/shared/api/error";
import { config } from "@tijiarat/shared/config";
import { ErrorState, PageLoading } from "@tijiarat/shared/layout/states";
import { conditionLabel, formatDate, formatPrice, placeLabel } from "@tijiarat/shared/lib/format";
import { listingActions } from "@tijiarat/shared/lib/listing-status";
import type { CategoryAttribute, OwnerListing } from "@tijiarat/shared/marketplace";
import { api } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { Card, CardContent } from "@tijiarat/shared/ui/card";
import { ExternalLink, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ViewsChart } from "@/components/analytics/views-chart";
import { listings } from "@/lib/api";
import { ListingActions } from "./listing-actions";
import { StatusBadge } from "./status-badge";
import { Thumb } from "./thumb";

export function useOwnListing(id: string) {
  const user = useSession((s) => s.user);
  return useQuery({ queryKey: ["listing", user?.id, id], queryFn: ({ signal }) => listings.preview(id, signal) });
}

export function useAttributes(categoryId: string | undefined) {
  return useQuery({ queryKey: ["attributes", categoryId], queryFn: ({ signal }) => catalogApi(api).attributes(categoryId!, { signal }), enabled: !!categoryId, staleTime: 300_000 });
}

const show = (value: string | number | boolean, def?: CategoryAttribute) => (typeof value === "boolean" ? (value ? "Yes" : "No") : `${value}${def?.unit ? ` ${def.unit}` : ""}`);

/** What buyers will see, built from the owner preview. */
export function ListingSummaryView({ listing, defs }: { listing: OwnerListing; defs: CategoryAttribute[] }) {
  const facts: [string, string][] = [
    ["Category", listing.category.name],
    ["Location", placeLabel(listing.location)],
    ...(listing.condition ? [["Condition", conditionLabel[listing.condition]] as [string, string]] : []),
    ...(listing.brand ? [["Brand", listing.brand] as [string, string]] : []),
    ...Object.entries(listing.attributes ?? {}).map(([key, value]): [string, string] => { const def = defs.find((d) => d.key === key); return [def?.label ?? key, show(value, def)]; }),
    ["Contact", [listing.contact.allowChat && "Chat", listing.contact.showPhone && "Phone number"].filter(Boolean).join(" and ") || "None"],
  ];
  return (
    <div className="grid gap-4">
      {listing.images.length > 0 ? (
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {listing.images.map((image) => <li key={image.id}><Thumb src={image.thumbUrl} className="size-28" /></li>)}
        </ul>
      ) : <p className="text-sm text-muted-foreground">No photos yet.</p>}
      <div>
        <p className="font-display text-2xl font-bold">{formatPrice(listing.price, listing.currency)}{listing.negotiable && <span className="ml-2 text-sm font-medium text-muted-foreground">Negotiable</span>}</p>
        <p className="font-semibold">{listing.title}</p>
      </div>
      <dl className="grid gap-x-6 text-sm sm:grid-cols-2">
        {facts.map(([label, value]) => <div key={label} className="flex justify-between gap-4 border-b border-border py-2"><dt className="text-muted-foreground">{label}</dt><dd className="text-right">{value}</dd></div>)}
      </dl>
      <p className="whitespace-pre-wrap break-words text-sm">{listing.description}</p>
    </div>
  );
}

export function ListingDetailPage({ id }: { id: string }) {
  const router = useRouter();
  const user = useSession((s) => s.user);
  const listing = useOwnListing(id);
  const stats = useQuery({ queryKey: ["listing-stats", user?.id, id], queryFn: ({ signal }) => listings.stats(id, signal) });
  const defs = useAttributes(listing.data?.category.id);
  if (listing.isLoading) return <PageLoading />;
  const l = listing.data;
  if (!l) return <ErrorState title="This listing didn't load" description={userMessage(listing.error)} onRetry={() => void listing.refetch()} />;
  const s = stats.data;
  const numbers: [string, string][] = s ? [
    ["Views", s.views.toLocaleString("en-US")],
    ["Favorites", s.favorites.toLocaleString("en-US")],
    ["Published", s.publishedAt ? formatDate(s.publishedAt) : "Not yet"],
    s.daysRemaining !== null ? ["Days left", String(s.daysRemaining)] : ["Expires", s.expiresAt ? formatDate(s.expiresAt) : "—"],
  ] : [];

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <h1 className="font-display text-2xl font-bold">{l.title}</h1>
          <div><StatusBadge status={l.status} /></div>
        </div>
        <div className="flex gap-2">
          {(l.status === "ACTIVE" || l.status === "SOLD") && <Button asChild variant="outline" size="sm" className="h-9"><a href={`${config.urls.web}/listing/${l.slug}`} target="_blank" rel="noreferrer"><ExternalLink aria-hidden /> Public page</a></Button>}
          {listingActions(l.status).includes("edit") && <Button asChild size="sm" className="h-9"><Link href={`/listings/${l.id}/edit`}><Pencil aria-hidden /> Edit</Link></Button>}
          <ListingActions listing={l} preview={false} onDeleted={() => router.replace("/listings")} />
        </div>
      </div>
      {l.status === "REJECTED" && l.rejectionReason && <Alert>Rejected: {l.rejectionReason}. Edit the listing and submit it again.</Alert>}
      {stats.isError && <Alert>{userMessage(stats.error)}</Alert>}
      {s && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {numbers.map(([label, value]) => <div key={label} className="grid gap-1 rounded-xl border border-border bg-card p-4 shadow-card"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-display text-xl font-bold">{value}</dd></div>)}
        </dl>
      )}
      <ViewsChart listingId={l.id} title="Performance timeline" />
      <Card><CardContent className="grid gap-4"><h2 className="font-display text-lg font-semibold">Preview</h2><ListingSummaryView listing={l} defs={defs.data ?? []} /></CardContent></Card>
    </div>
  );
}
