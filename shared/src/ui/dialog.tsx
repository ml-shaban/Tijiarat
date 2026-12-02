"use client";

import { X } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import { cn } from "../lib/utils";

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;

export function DialogContent({ title, description, className, children }: { title: string; description?: string; className?: string; children: React.ReactNode }) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-40 bg-charcoal/60" />
      {/* Bottom sheet on phones, centred dialog from small tablets up. */}
      <Primitive.Content
        {...(!description && { "aria-describedby": undefined })}
        className={cn("fixed inset-x-0 bottom-0 z-50 grid max-h-[90dvh] content-start gap-4 overflow-y-auto rounded-t-2xl bg-card p-5 shadow-popover sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl", className)}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="grid gap-1">
            <Primitive.Title className="font-display text-lg font-semibold">{title}</Primitive.Title>
            {description && <Primitive.Description className="text-sm text-muted-foreground">{description}</Primitive.Description>}
          </div>
          <Primitive.Close aria-label="Close" className="grid size-9 shrink-0 place-items-center rounded-lg outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
            <X className="size-4" aria-hidden />
          </Primitive.Close>
        </div>
        {children}
      </Primitive.Content>
    </Primitive.Portal>
  );
}
