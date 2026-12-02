"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { engagementApi } from "@tijiarat/shared/api/engagement.api";
import { userMessage } from "@tijiarat/shared/api/error";
import { loginPath } from "@tijiarat/shared/lib/redirect";
import { cn } from "@tijiarat/shared/lib/utils";
import { api } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Heart } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createBatcher } from "@/lib/batch";

const engagement = engagementApi(api);
// A grid of 24 cards asks once, not 24 times (the check endpoint takes up to 50 ids).
const isFavorite = createBatcher((ids) => engagement.checkFavorites(ids), 50);

export function FavoriteButton({ listingId, label, className }: { listingId: string; label?: boolean; className?: string }) {
  const { status, user } = useSession();
  const router = useRouter();
  const queries = useQueryClient();
  const key = ["favorite", user?.id, listingId];
  const { data: saved = false } = useQuery({ queryKey: key, queryFn: () => isFavorite(listingId), enabled: status === "authenticated" });

  const toggle = useMutation({
    mutationFn: (next: boolean) => (next ? engagement.addFavorite(listingId) : engagement.removeFavorite(listingId)),
    onMutate: (next) => queries.setQueryData(key, next),
    onSuccess: () => queries.invalidateQueries({ queryKey: ["favorites"] }),
    onError: (error, next) => {
      queries.setQueryData(key, !next);
      toast.error(userMessage(error));
    },
  });

  const click = () => {
    if (status !== "authenticated") return router.push(loginPath(window.location.pathname + window.location.search));
    toggle.mutate(!saved);
  };

  return (
    <button
      type="button"
      onClick={click}
      disabled={status === "loading" || toggle.isPending}
      aria-pressed={saved}
      aria-label={label ? undefined : saved ? "Remove from favorites" : "Save to favorites"}
      className={cn("inline-flex items-center justify-center gap-2 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring", label ? "h-11 rounded-lg border border-border bg-card px-4 text-sm font-semibold hover:bg-muted" : "size-9 bg-card/95 shadow-card hover:bg-card", className)}
    >
      <Heart className={cn("size-[18px]", saved && "fill-primary text-primary")} aria-hidden />
      {label && (saved ? "Saved" : "Save")}
    </button>
  );
}
