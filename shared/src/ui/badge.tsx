import { cn } from "../lib/utils";

export const Badge = ({ className, ...props }: React.ComponentProps<"span">) => (
  <span className={cn("inline-flex items-center rounded-md bg-mint px-2 py-0.5 text-xs font-semibold text-primary-hover", className)} {...props} />
);
