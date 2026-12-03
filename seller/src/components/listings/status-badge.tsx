import { listingStatusLabel } from "@tijiarat/shared/lib/listing-status";
import { cn } from "@tijiarat/shared/lib/utils";
import type { ListingStatus } from "@tijiarat/shared/marketplace";
import { Badge } from "@tijiarat/shared/ui/badge";

const TONE: Record<ListingStatus, string> = {
  ACTIVE: "bg-mint text-primary-hover", PENDING_REVIEW: "bg-amber-100 text-amber-900", REJECTED: "bg-destructive/10 text-destructive",
  REMOVED: "bg-destructive/10 text-destructive", SOLD: "bg-charcoal text-white", EXPIRED: "bg-muted text-muted-foreground",
  DRAFT: "bg-muted text-muted-foreground", ARCHIVED: "bg-muted text-muted-foreground",
};

export const StatusBadge = ({ status }: { status: ListingStatus }) => <Badge className={cn("whitespace-nowrap", TONE[status])}>{listingStatusLabel[status]}</Badge>;
