"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { engagementApi } from "@tijiarat/shared/api/engagement.api";
import { userMessage } from "@tijiarat/shared/api/error";
import { EmptyState, ErrorState } from "@tijiarat/shared/layout/states";
import { api } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Button } from "@tijiarat/shared/ui/button";
import { Heart } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ListingGrid, ListingGridSkeleton } from "@/components/listings/listing-card";
import { Title } from "@tijiarat/shared/account/section";

export function Favorites() {
  const user = useSession((s) => s.user);
  const [page, setPage] = useState(1);
  const result = useQuery({ queryKey: ["favorites", user?.id, page], queryFn: ({ signal }) => engagementApi(api).favorites(page, signal), placeholderData: keepPreviousData, staleTime: 0 });
  const meta = result.data?.meta;
  return (
    <div className="grid gap-5">
      <Title>Favorites</Title>
      {result.isLoading ? <ListingGridSkeleton count={4} />
        : result.isError ? <ErrorState title="Favorites didn't load" description={userMessage(result.error)} onRetry={() => void result.refetch()} />
        : !result.data?.items.length ? <EmptyState icon={<Heart />} title={page > 1 ? "Nothing on this page" : "No favorites yet"} description="Tap the heart on a listing to save it here."
            action={page > 1 ? <Button onClick={() => setPage(1)}>Back to the first page</Button> : <Button asChild><Link href="/search">Browse listings</Link></Button>} />
        : <ListingGrid listings={result.data.items} wide={false} />}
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
