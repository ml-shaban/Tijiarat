"use client";

import { Avatar as Primitive } from "radix-ui";
import { cn, initials } from "../lib/utils";

export function Avatar({ name, src, className }: { name: string; src?: string | null; className?: string }) {
  return (
    <Primitive.Root className={cn("inline-grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-mint text-sm font-semibold text-primary-hover", className)}>
      {src && <Primitive.Image src={src} alt="" className="size-full object-cover" />}
      <Primitive.Fallback>{initials(name) || "?"}</Primitive.Fallback>
    </Primitive.Root>
  );
}
