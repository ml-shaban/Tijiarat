"use client";

import { X } from "lucide-react";
import { Dialog } from "radix-ui";
import { cn } from "../lib/utils";

export const Sheet = Dialog.Root;
export const SheetTrigger = Dialog.Trigger;
export const SheetClose = Dialog.Close;

export function SheetContent({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-40 bg-charcoal/50" />
      <Dialog.Content aria-describedby={undefined} className={cn("fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col gap-4 overflow-y-auto bg-card p-4 shadow-popover", className)}>
        <div className="flex items-center justify-between">
          <Dialog.Title className="font-display text-base font-semibold">{title}</Dialog.Title>
          <Dialog.Close className="grid size-9 place-items-center rounded-lg outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" aria-label="Close menu">
            <X className="size-4" aria-hidden />
          </Dialog.Close>
        </div>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  );
}
