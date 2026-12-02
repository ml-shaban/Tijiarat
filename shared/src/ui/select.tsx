import { cn } from "../lib/utils";

/** Native select: the platform picker is the most usable one on Android and iPhone. */
export function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn("h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30 sm:text-sm", className)}
      {...props}
    />
  );
}
