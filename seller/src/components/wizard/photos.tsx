"use client";

import { useQueryClient } from "@tanstack/react-query";
import { IMAGE_TYPES, uploadToStorage } from "@tijiarat/shared/api/upload";
import type { ListingImage, OwnerListing } from "@tijiarat/shared/marketplace";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Badge } from "@tijiarat/shared/ui/badge";
import { Button } from "@tijiarat/shared/ui/button";
import { ArrowLeft, ArrowRight, ImagePlus, Loader2, Star, Trash2 } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { LISTING_KEYS, listings, reason } from "@/lib/api";

interface Upload {
  key: string;
  file: File;
  preview: string;
  error?: string;
}

export function move<T>(list: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Photos are saved to the listing as soon as they upload, so nothing here waits for a "save". */
export function Photos({ listing, onBusy }: { listing: OwnerListing; onBusy: (busy: boolean) => void }) {
  const queries = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [busy, setBusy] = useState(false);
  const images = [...listing.images].sort((a, b) => a.position - b.position);
  const reload = () => Promise.all(LISTING_KEYS.map((key) => queries.invalidateQueries({ queryKey: [key] })));

  const lock = (value: boolean) => { setBusy(value); onBusy(value); };

  // One at a time: kinder to phone connections, and the order chosen is the order saved.
  async function send(batch: Upload[]) {
    lock(true);
    for (const item of batch) {
      setUploads((all) => all.map((u) => (u.key === item.key ? { ...u, error: undefined } : u)));
      try {
        const ticket = await listings.presignImage(listing.id, { contentType: item.file.type, sizeBytes: item.file.size });
        await uploadToStorage(ticket.upload, item.file);
        await listings.confirmImage(listing.id, ticket.imageId);
        await reload();
        discard(item);
      } catch (error) {
        setUploads((all) => all.map((u) => (u.key === item.key ? { ...u, error: reason(error) } : u)));
      }
    }
    lock(false);
  }

  function discard(item: Upload) {
    URL.revokeObjectURL(item.preview);
    setUploads((all) => all.filter((u) => u.key !== item.key));
  }

  function choose(files: FileList | null) {
    const chosen = [...(files ?? [])];
    const accepted = chosen.filter((f) => IMAGE_TYPES.includes(f.type));
    if (accepted.length < chosen.length) toast.error("Only JPG, PNG and WebP photos can be added.");
    const batch = accepted.map((file) => ({ key: crypto.randomUUID(), file, preview: URL.createObjectURL(file) }));
    setUploads((all) => [...all, ...batch]);
    if (batch.length) void send(batch);
  }

  async function change(task: () => Promise<unknown>) {
    lock(true);
    try {
      await task();
    } catch (error) {
      toast.error(reason(error));
    }
    await reload();
    lock(false);
  }

  const reorder = (index: number, by: -1 | 1) => change(() => listings.reorderImages(listing.id, move<ListingImage>(images, index, by).map((i) => i.id)));

  return (
    <div className="grid gap-4">
      <input ref={input} type="file" multiple accept={IMAGE_TYPES.join(",")} className="sr-only" tabIndex={-1} aria-label="Photos" onChange={(e) => { choose(e.target.files); e.target.value = ""; }} />
      <Button type="button" variant="outline" className="h-24 border-dashed" disabled={busy} onClick={() => input.current?.click()}><ImagePlus aria-hidden /> Add photos (JPG, PNG or WebP)</Button>
      {!images.length && !uploads.length && <p className="text-sm text-muted-foreground">No photos yet. A listing needs at least one before it can be published.</p>}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {images.map((image, index) => (
          <li key={image.id} className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="relative aspect-[4/3] bg-muted">
              {image.thumbUrl && <Image src={image.thumbUrl} alt={`Photo ${index + 1}`} fill sizes="240px" className="object-cover" />}
              {image.isCover && <Badge className="absolute left-2 top-2 bg-primary text-primary-foreground">Cover</Badge>}
            </div>
            <div className="flex justify-between p-1">
              <Button variant="ghost" size="icon" className="size-9" disabled={busy || index === 0} aria-label={`Move photo ${index + 1} earlier`} onClick={() => reorder(index, -1)}><ArrowLeft aria-hidden /></Button>
              <Button variant="ghost" size="icon" className="size-9" disabled={busy || index === images.length - 1} aria-label={`Move photo ${index + 1} later`} onClick={() => reorder(index, 1)}><ArrowRight aria-hidden /></Button>
              <Button variant="ghost" size="icon" className="size-9" disabled={busy || image.isCover} aria-label={`Use photo ${index + 1} as cover`} title="Use as cover" onClick={() => change(() => listings.setCover(listing.id, image.id))}><Star aria-hidden /></Button>
              <Button variant="ghost" size="icon" className="size-9" disabled={busy} aria-label={`Remove photo ${index + 1}`} onClick={() => change(() => listings.removeImage(listing.id, image.id))}><Trash2 aria-hidden /></Button>
            </div>
          </li>
        ))}
        {uploads.map((u) => (
          <li key={u.key} className="grid content-start gap-2 overflow-hidden rounded-xl border border-border bg-card pb-2">
            <div className="relative aspect-[4/3] bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimise */}
              <img src={u.preview} alt="" className="size-full object-cover opacity-60" />
              {!u.error && <span className="absolute inset-0 grid place-items-center" role="status"><Loader2 className="size-6 animate-spin" aria-hidden /><span className="sr-only">Uploading {u.file.name}</span></span>}
            </div>
            {u.error && (
              <div className="grid gap-2 px-2">
                <Alert>{u.error}</Alert>
                <div className="flex gap-2"><Button size="sm" disabled={busy} onClick={() => void send([u])}>Retry</Button><Button size="sm" variant="ghost" onClick={() => discard(u)}>Discard</Button></div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
