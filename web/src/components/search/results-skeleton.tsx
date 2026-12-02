import { Skeleton } from "@tijiarat/shared/ui/skeleton";
import { ListingGridSkeleton } from "@/components/listings/listing-card";

export const ResultsSkeleton = () => (
  <div className="grid gap-6 lg:grid-cols-[17rem_1fr]" role="status">
    <span className="sr-only">Loading results</span>
    <Skeleton className="hidden h-96 lg:block" />
    <div className="grid content-start gap-4">
      <Skeleton className="h-8 w-56" />
      <ListingGridSkeleton />
    </div>
  </div>
);
