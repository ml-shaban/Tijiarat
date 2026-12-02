import { cn } from "../lib/utils";

export const Card = ({ className, ...props }: React.ComponentProps<"div">) => <div className={cn("rounded-xl border border-border bg-card shadow-card", className)} {...props} />;
export const CardHeader = ({ className, ...props }: React.ComponentProps<"div">) => <div className={cn("grid gap-1 p-5 pb-0", className)} {...props} />;
export const CardTitle = ({ className, ...props }: React.ComponentProps<"h2">) => <h2 className={cn("font-display text-lg font-semibold", className)} {...props} />;
export const CardContent = ({ className, ...props }: React.ComponentProps<"div">) => <div className={cn("p-5", className)} {...props} />;
