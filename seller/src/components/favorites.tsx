"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { engagementApi } from "@tijiarat/shared/api/engagement.api";
import { userMessage } from "@tijiarat/shared/api/error";
import { config } from "@tijiarat/shared/config";
import { EmptyState, ErrorState } from "@tijiarat/shared/layout/states";
import { formatPrice, placeLabel } from "@tijiarat/shared/lib/format";
import { api } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Button } from "@tijiarat/shared/ui/button";
import { Pager } from "@tijiarat/shared/ui/pager";
import { Skeleton } from "@tijiarat/shared/ui/skeleton";
import { Heart } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/listings/status-badge";
import { Thumb } from "@/components/listings/thumb";

const engagement = engagementApi(api);

export function Favorites() {
  const user = useSession((s) => s.user);
  const queries = useQueryClient();
  const [page, setPage] = useState(1);
  const result = useQuery({ queryKey: ["favorites", user?.id, page], queryFn: ({ signal }) => engagement.favorites(page, signal), placeholderData: keepPreviousData, staleTime: 0 });
  const remove = useMutation({
    mutationFn: (id: string) => engagement.removeFavorite(id),
    onSuccess: () => queries.invalidateQueries({ queryKey: ["favorites"] }),
    onError: (error) => toast.error(userMessage(error)),
  });
  const browse = <Button asChild><a href={`${config.urls.web}/search`}>Browse listings</a></Button>;
  return (
    <div className="grid gap-5">
      <h1 className="font-display text-2xl font-bold">Favorites</h1>
      {result.isLoading ? <div className="grid gap-3"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
        : result.isError && !result.data ? <ErrorState title="Favorites didn't load" description={userMessage(result.error)} onRetry={() => void result.refetch()} />
        : !result.data?.items.length ? <EmptyState icon={<Heart />} title={page > 1 ? "Nothing on this page" : "No favorites yet"} description="Listings you save while browsing appear here." action={page > 1 ? <Button onClick={() => setPage(1)}>First page</Button> : browse} />
        : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {result.data.items.map((l) => (
              <li key={l.id} className="flex gap-3 rounded-xl border border-border bg-card p-3">
                <Thumb src={l.coverImage} className="size-20" />
                <div className="grid min-w-0 flex-1 content-start gap-1">
                  <a href={`${config.urls.web}/listing/${l.slug}`} className="truncate font-semibold hover:text-primary">{l.title}</a>
                  <p className="font-display font-bold">{formatPrice(l.price, l.currency)}</p>
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">{l.status !== "ACTIVE" && <StatusBadge status={l.status} />}<span className="truncate">{placeLabel(l.location)}</span></p>
                </div>
                <Button variant="ghost" size="icon" className="size-9" aria-label={`Remove ${l.title} from favorites`} disabled={remove.isPending} onClick={() => remove.mutate(l.id)}><Heart className="fill-primary text-primary" aria-hidden /></Button>
              </li>
            ))}
          </ul>
        )}
      {result.data && <Pager page={page} totalPages={result.data.meta.totalPages} onPage={setPage} />}
    </div>
  );
}
