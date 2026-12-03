import { cn } from "@tijiarat/shared/lib/utils";
import { ImageOff } from "lucide-react";
import Image from "next/image";

export function Thumb({ src, className }: { src: string | null; className?: string }) {
  return (
    <span className={cn("relative block size-14 shrink-0 overflow-hidden rounded-lg bg-muted", className)}>
      {src ? <Image src={src} alt="" fill sizes="96px" className="object-cover" /> : <span className="grid size-full place-items-center text-muted-foreground"><ImageOff className="size-5" aria-label="No photo" /></span>}
    </span>
  );
}
