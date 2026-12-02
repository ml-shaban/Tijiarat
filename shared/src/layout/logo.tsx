import { cn } from "../lib/utils";

/** تجارت ("tijarat": trade) is the brand's own word, so it is the mark. */
export function Logo({ product, inverted, className }: { product?: string; inverted?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span className={cn("grid size-9 place-items-center rounded-[10px]", inverted ? "bg-mint text-primary-hover" : "bg-primary text-primary-foreground")} aria-hidden>
        <span lang="ur" className="font-urdu -mt-2 text-xl leading-none">ت</span>
      </span>
      <span className="font-display text-xl font-bold tracking-tight">Tijiarat</span>
      {product && <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-semibold", inverted ? "bg-white/10" : "bg-muted text-muted-foreground")}>{product}</span>}
    </span>
  );
}
