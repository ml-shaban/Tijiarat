import { cn } from "../lib/utils";

export const Skeleton = ({ className }: { className?: string }) => <div className={cn("animate-pulse rounded-lg bg-muted motion-reduce:animate-none", className)} aria-hidden />;
