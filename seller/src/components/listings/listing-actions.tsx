"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { listingActions, publishLabel, type ListingAction } from "@tijiarat/shared/lib/listing-status";
import type { ListingStatus, OwnerListing } from "@tijiarat/shared/marketplace";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { Dialog, DialogContent } from "@tijiarat/shared/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@tijiarat/shared/ui/dropdown-menu";
import { Field } from "@tijiarat/shared/ui/field";
import { Select } from "@tijiarat/shared/ui/select";
import { BadgeCheck, Copy, Eye, MoreHorizontal, Pause, Pencil, Play, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { chat, LISTING_KEYS, listings, reason } from "@/lib/api";

interface Props {
  listing: { id: string; title: string; status: ListingStatus };
  /** Hide "Preview" on the preview page itself. */
  preview?: boolean;
  onDeleted?: () => void;
}

const PUBLISHED: Partial<Record<ListingStatus, string>> = { ACTIVE: "Your listing is live", PENDING_REVIEW: "Sent for review. It goes live once approved" };

export function ListingActions({ listing, preview = true, onDeleted }: Props) {
  const router = useRouter();
  const queries = useQueryClient();
  const [dialog, setDialog] = useState<"delete" | "sold" | null>(null);
  const actions = listingActions(listing.status);
  const run = useMutation({
    mutationFn: ({ task }: { task: () => Promise<unknown>; done: (result: unknown) => void }) => task(),
    onSuccess: (result, { done }) => {
      setDialog(null);
      done(result);
      LISTING_KEYS.forEach((key) => void queries.invalidateQueries({ queryKey: [key] }));
    },
    onError: (error) => toast.error(reason(error)),
  });
  const act = <T,>(task: () => Promise<T>, done: (result: T) => void) => run.mutate({ task, done: done as (result: unknown) => void });

  if (!actions.length) return null;
  const has = (action: ListingAction) => actions.includes(action);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" className="size-9" disabled={run.isPending} aria-label={`Actions for ${listing.title}`}><MoreHorizontal aria-hidden /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {preview && <DropdownMenuItem asChild><Link href={`/listings/${listing.id}`}><Eye aria-hidden /> Preview and stats</Link></DropdownMenuItem>}
          {has("edit") && <DropdownMenuItem asChild><Link href={`/listings/${listing.id}/edit`}><Pencil aria-hidden /> Edit</Link></DropdownMenuItem>}
          {has("publish") && <DropdownMenuItem onSelect={() => act(() => listings.publish(listing.id), (l) => toast.success(PUBLISHED[l.status] ?? "Submitted"))}><Play aria-hidden /> {publishLabel(listing.status)}</DropdownMenuItem>}
          {has("pause") && <DropdownMenuItem onSelect={() => act(() => listings.pause(listing.id), () => toast.success("Listing paused"))}><Pause aria-hidden /> Pause</DropdownMenuItem>}
          {has("markSold") && <DropdownMenuItem onSelect={() => setDialog("sold")}><BadgeCheck aria-hidden /> Mark as sold</DropdownMenuItem>}
          {has("renew") && <DropdownMenuItem onSelect={() => act(() => listings.renew(listing.id), () => toast.success("Listing renewed"))}><RefreshCw aria-hidden /> Renew</DropdownMenuItem>}
          {has("duplicate") && <DropdownMenuItem onSelect={() => act(() => listings.duplicate(listing.id), (copy: OwnerListing) => { toast.success("Copied as a new draft"); router.push(`/listings/${copy.id}/edit`); })}><Copy aria-hidden /> Duplicate</DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-destructive" onSelect={() => setDialog("delete")}><Trash2 aria-hidden /> Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialog === "delete"} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent title="Delete this listing?" description={`"${listing.title}" and its photos will be removed. This can't be undone.`}>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDialog(null)}>Keep it</Button>
            <Button variant="destructive" loading={run.isPending} onClick={() => act(() => listings.remove(listing.id), () => { toast.success("Listing deleted"); onDeleted?.(); })}>Delete listing</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "sold"} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent title="Mark as sold" description="The listing stops receiving new messages.">
          <SoldForm listingId={listing.id} busy={run.isPending} onSubmit={(buyerId) => act(() => listings.markSold(listing.id, buyerId), () => toast.success("Marked as sold"))} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function SoldForm({ listingId, busy, onSubmit }: { listingId: string; busy: boolean; onSubmit: (buyerId?: string) => void }) {
  const user = useSession((s) => s.user);
  const [buyer, setBuyer] = useState("");
  // There is no "who messaged about this listing" endpoint, so the most recent selling chats are filtered here.
  const chats = useQuery({ queryKey: ["conversations", user?.id, "buyers", listingId], queryFn: ({ signal }) => chat.list({ role: "selling", archived: false, page: 1, limit: 50 }, signal) });
  const buyers = chats.data?.items.filter((c) => c.listing.id === listingId) ?? [];
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); onSubmit(buyer || undefined); }}>
      {chats.isError && <Alert>Your buyers didn&apos;t load. You can still mark the listing as sold.</Alert>}
      <Field label="Who bought it? (optional)" hint="Naming the buyer marks their review as a verified purchase.">
        {(p) => (
          <Select {...p} value={buyer} onChange={(e) => setBuyer(e.target.value)} disabled={chats.isLoading}>
            <option value="">Someone else, or don&apos;t say</option>
            {buyers.map((c) => <option key={c.id} value={c.otherUser.id}>{c.otherUser.fullName}</option>)}
          </Select>
        )}
      </Field>
      <Button type="submit" loading={busy}>Mark as sold</Button>
    </form>
  );
}
