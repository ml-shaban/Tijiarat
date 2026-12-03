"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { userMessage } from "@tijiarat/shared/api/error";
import { EmptyState, ErrorState } from "@tijiarat/shared/layout/states";
import { formatDate, formatPrice } from "@tijiarat/shared/lib/format";
import { cn } from "@tijiarat/shared/lib/utils";
import type { ListingStatus, OwnerListingCard } from "@tijiarat/shared/marketplace";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Button } from "@tijiarat/shared/ui/button";
import { Pager } from "@tijiarat/shared/ui/pager";
import { Skeleton } from "@tijiarat/shared/ui/skeleton";
import { Eye, Heart, List, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { listings } from "@/lib/api";
import { ListingActions } from "./listing-actions";
import { StatusBadge } from "./status-badge";
import { Thumb } from "./thumb";

const FILTERS: { value: ListingStatus | ""; label: string }[] = [
  { value: "", label: "All" }, { value: "ACTIVE", label: "Active" }, { value: "PENDING_REVIEW", label: "Pending" }, { value: "REJECTED", label: "Rejected" },
  { value: "SOLD", label: "Sold" }, { value: "EXPIRED", label: "Expired" }, { value: "DRAFT", label: "Drafts" }, { value: "ARCHIVED", label: "Paused" },
];

const Title = ({ listing }: { listing: OwnerListingCard }) => (
  <div className="grid min-w-0 gap-0.5">
    {listing.status === "REMOVED" ? <span className="line-clamp-2 font-semibold">{listing.title}</span>
      : <Link href={`/listings/${listing.id}`} className="line-clamp-2 font-semibold hover:text-primary">{listing.title}</Link>}
    {(listing.status === "REJECTED" || listing.status === "REMOVED") && listing.rejectionReason && <p className="line-clamp-2 text-xs text-destructive">{listing.rejectionReason}</p>}
  </div>
);

export function MyListings() {
  const user = useSession((s) => s.user);
  const router = useRouter();
  const params = useSearchParams();
  const status = FILTERS.find((f) => f.value === params.get("status"))?.value ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const go = (next: string, nextPage: number) => {
    const query = new URLSearchParams();
    if (next) query.set("status", next);
    if (nextPage > 1) query.set("page", String(nextPage));
    router.replace(`/listings${query.size ? `?${query}` : ""}`, { scroll: false });
  };
  const result = useQuery({
    queryKey: ["my-listings", user?.id, status, page],
    queryFn: ({ signal }) => listings.mine({ status, page, limit: 20 }, signal),
    placeholderData: keepPreviousData,
  });
  const items = result.data?.items ?? [];
  const create = <Button asChild><Link href="/listings/new"><Plus aria-hidden /> Create listing</Link></Button>;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">My listings</h1>
        {create}
      </div>
      <div className="flex gap-1 overflow-x-auto" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => <Button key={f.label} size="sm" variant={status === f.value ? "mint" : "ghost"} aria-pressed={status === f.value} onClick={() => go(f.value, 1)}>{f.label}</Button>)}
      </div>

      {result.isLoading ? <div className="grid gap-3"><Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
        : result.isError && !result.data ? <ErrorState title="Your listings didn't load" description={userMessage(result.error)} onRetry={() => void result.refetch()} />
        : !items.length ? <EmptyState icon={<List />} title={status || page > 1 ? "Nothing here" : "You haven't listed anything yet"} description={status ? "No listings with this status." : "Create your first listing to start selling."} action={create} />
        : (
          <>
            {/* Phones and tablets get cards; a nine-column table needs a wide screen. */}
            <ul className="grid gap-3 xl:hidden">
              {items.map((l) => (
                <li key={l.id} className="flex gap-3 rounded-xl border border-border bg-card p-3">
                  <Thumb src={l.coverImage} className="size-20" />
                  <div className="grid min-w-0 flex-1 content-start gap-1">
                    <Title listing={l} />
                    <p className="font-display font-bold">{formatPrice(l.price, l.currency)}</p>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <StatusBadge status={l.status} /><span>{l.category.name}</span>
                      <span className="flex items-center gap-1"><Eye className="size-3.5" aria-label="Views" />{l.views}</span>
                      <span className="flex items-center gap-1"><Heart className="size-3.5" aria-label="Favorites" />{l.favorites}</span>
                      <span>{formatDate(l.createdAt)}</span>
                    </p>
                  </div>
                  <ListingActions listing={l} />
                </li>
              ))}
            </ul>
            <div className={cn("hidden overflow-x-auto rounded-xl border border-border bg-card xl:block", result.isPlaceholderData && "opacity-60")}>
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted text-left text-xs text-muted-foreground">
                  <tr>{["Photo", "Title", "Price", "Category", "Status", "Views", "Favorites", "Created", "Actions"].map((h) => <th key={h} scope="col" className={cn("px-3 py-2.5 font-semibold", (h === "Views" || h === "Favorites") && "text-right", (h === "Photo" || h === "Actions") && "w-px")}>{h === "Photo" || h === "Actions" ? <span className="sr-only">{h}</span> : h}</th>)}</tr>
                </thead>
                <tbody>
                  {items.map((l) => (
                    <tr key={l.id} className="border-b border-border last:border-0">
                      <td className="px-3 py-2"><Thumb src={l.coverImage} /></td>
                      <td className="max-w-64 px-3 py-2"><Title listing={l} /></td>
                      <td className="whitespace-nowrap px-3 py-2 font-semibold">{formatPrice(l.price, l.currency)}</td>
                      <td className="px-3 py-2">{l.category.name}</td>
                      <td className="px-3 py-2"><StatusBadge status={l.status} /></td>
                      <td className="px-3 py-2 text-right tabular-nums">{l.views}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{l.favorites}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{formatDate(l.createdAt)}</td>
                      <td className="px-3 py-2"><ListingActions listing={l} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      {result.data && <Pager page={page} totalPages={result.data.meta.totalPages} onPage={(next) => go(status, next)} />}
    </div>
  );
}
