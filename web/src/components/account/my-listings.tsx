"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { userMessage } from "@tijiarat/shared/api/error";
import { listingsApi } from "@tijiarat/shared/api/listings.api";
import { formatDate, formatPrice, placeLabel } from "@tijiarat/shared/lib/format";
import { EmptyState, ErrorState } from "@tijiarat/shared/layout/states";
import type { ListingStatus } from "@tijiarat/shared/marketplace";
import { api } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Badge } from "@tijiarat/shared/ui/badge";
import { Button } from "@tijiarat/shared/ui/button";
import { Select } from "@tijiarat/shared/ui/select";
import { Skeleton } from "@tijiarat/shared/ui/skeleton";
import { ImageOff, List } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Title } from "./section";

const STATUS: Record<ListingStatus, string> = { DRAFT: "Draft", PENDING_REVIEW: "In review", ACTIVE: "Live", REJECTED: "Rejected", SOLD: "Sold", EXPIRED: "Expired", ARCHIVED: "Archived", REMOVED: "Removed" };

export function MyListings() {
  const user = useSession((s) => s.user);
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const result = useQuery({
    queryKey: ["my-listings", user?.id, status, page],
    queryFn: ({ signal }) => listingsApi(api).mine({ status: status || undefined, page, limit: 20 }, signal),
    placeholderData: keepPreviousData,
  });
  const meta = result.data?.meta;
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Title>My listings</Title>
        <Select aria-label="Status" className="w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {Object.entries(STATUS).filter(([v]) => v !== "REMOVED").map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </Select>
      </div>
      {result.isLoading ? <div className="grid gap-3"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
        : result.isError ? <ErrorState title="Your listings didn't load" description={userMessage(result.error)} onRetry={() => void result.refetch()} />
        : !result.data?.items.length ? <EmptyState icon={<List />} title={status ? "None with this status" : "You haven't listed anything yet"} />
        : (
          <ul className="grid gap-3">
            {result.data.items.map((l) => {
              const visible = l.status === "ACTIVE" || l.status === "SOLD";
              return (
                <li key={l.id} className="flex gap-3 rounded-xl border border-border bg-card p-3">
                  <div className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-muted">
                    {l.coverImage ? <Image src={l.coverImage} alt="" fill sizes="80px" className="object-cover" /> : <span className="grid size-full place-items-center text-muted-foreground"><ImageOff className="size-5" aria-label="No photo" /></span>}
                  </div>
                  <div className="grid min-w-0 flex-1 content-start gap-1">
                    {visible ? <Link href={`/listing/${l.slug}`} className="truncate font-semibold hover:text-primary">{l.title}</Link> : <p className="truncate font-semibold">{l.title}</p>}
                    <p className="font-display font-bold">{formatPrice(l.price, l.currency)}</p>
                    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge>{STATUS[l.status]}</Badge><span>{placeLabel(l.location)}</span><span>Created {formatDate(l.createdAt)}</span></p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      {meta && meta.totalPages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-center gap-3">
          <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-sm text-muted-foreground">Page {page} of {meta.totalPages}</span>
          <Button variant="outline" disabled={page >= meta.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </nav>
      )}
    </div>
  );
}
