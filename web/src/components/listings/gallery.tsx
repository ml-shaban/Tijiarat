"use client";

import { cn } from "@tijiarat/shared/lib/utils";
import type { ListingImage } from "@tijiarat/shared/marketplace";
import { Dialog, DialogContent } from "@tijiarat/shared/ui/dialog";
import { ChevronLeft, ChevronRight, ImageOff, ZoomIn, ZoomOut } from "lucide-react";
import Image from "next/image";
import { useState } from "react";

export function Gallery({ images, title }: { images: ListingImage[]; title: string }) {
  const photos = images.filter((i) => i.url).sort((a, b) => Number(b.isCover) - Number(a.isCover) || a.position - b.position);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [origin, setOrigin] = useState("50% 50%");
  if (!photos.length) {
    return <div className="grid aspect-[4/3] place-items-center rounded-xl bg-muted text-muted-foreground"><span className="flex items-center gap-2"><ImageOff className="size-5" aria-hidden /> No photos</span></div>;
  }
  const photo = photos[Math.min(index, photos.length - 1)];
  const step = (delta: number) => { setZoomed(false); setIndex((i) => (i + delta + photos.length) % photos.length); };
  const keys = (e: React.KeyboardEvent) => { if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); };
  const arrow = "absolute top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-card/95 shadow-card outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const arrows = photos.length > 1 && (
    <>
      <button type="button" className={cn(arrow, "left-2")} onClick={() => step(-1)} aria-label="Previous photo"><ChevronLeft className="size-5" aria-hidden /></button>
      <button type="button" className={cn(arrow, "right-2")} onClick={() => step(1)} aria-label="Next photo"><ChevronRight className="size-5" aria-hidden /></button>
    </>
  );

  return (
    <div className="grid gap-3" onKeyDown={keys}>
      <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-charcoal">
        <button type="button" className="absolute inset-0 cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" onClick={() => { setZoomed(false); setOpen(true); }} aria-label="View photo full screen">
          <Image src={photo.url!} alt={`${title}, photo ${index + 1}`} fill priority sizes="(min-width: 1024px) 680px, 100vw" className="object-contain" />
        </button>
        {arrows}
        <span className="pointer-events-none absolute bottom-2 right-2 rounded-md bg-charcoal/80 px-2 py-1 text-xs font-semibold text-white">{index + 1} / {photos.length}</span>
      </div>
      {photos.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {photos.map((p, i) => (
            <li key={p.id} className="shrink-0">
              <button type="button" onClick={() => setIndex(i)} aria-label={`Photo ${i + 1}`} aria-current={i === index} className={cn("relative block h-16 w-20 overflow-hidden rounded-lg border-2 outline-none focus-visible:ring-2 focus-visible:ring-ring", i === index ? "border-primary" : "border-transparent")}>
                <Image src={p.thumbUrl ?? p.url!} alt="" fill sizes="80px" className="object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={`Photo ${index + 1} of ${photos.length}`} className="h-[90dvh] grid-rows-[auto_1fr] sm:max-w-5xl">
          <div className="relative min-h-0 overflow-hidden rounded-lg bg-charcoal" onKeyDown={keys}>
            <button
              type="button"
              className={cn("absolute inset-0 outline-none", zoomed ? "cursor-zoom-out" : "cursor-zoom-in")}
              aria-label={zoomed ? "Zoom out" : "Zoom in"}
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                // Keyboard activation has no pointer position, so zoom into the middle.
                setOrigin(e.detail ? `${((e.clientX - box.left) / box.width) * 100}% ${((e.clientY - box.top) / box.height) * 100}%` : "50% 50%");
                setZoomed((z) => !z);
              }}
              onPointerMove={(e) => {
                if (!zoomed) return;
                const box = e.currentTarget.getBoundingClientRect();
                setOrigin(`${((e.clientX - box.left) / box.width) * 100}% ${((e.clientY - box.top) / box.height) * 100}%`);
              }}
            >
              <Image src={photo.url!} alt={`${title}, photo ${index + 1}`} fill sizes="100vw" className="object-contain transition-transform" style={{ transform: zoomed ? "scale(2.4)" : undefined, transformOrigin: origin }} />
            </button>
            {arrows}
            <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-card/90 p-2">{zoomed ? <ZoomOut className="size-4" aria-hidden /> : <ZoomIn className="size-4" aria-hidden />}</span>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
