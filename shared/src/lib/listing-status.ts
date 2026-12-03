import type { ListingStatus } from "../types/marketplace";

export const listingStatusLabel: Record<ListingStatus, string> = {
  DRAFT: "Draft", PENDING_REVIEW: "In review", ACTIVE: "Live", REJECTED: "Rejected",
  SOLD: "Sold", EXPIRED: "Expired", ARCHIVED: "Paused", REMOVED: "Removed",
};

export type ListingAction = "edit" | "publish" | "pause" | "markSold" | "renew" | "duplicate" | "delete";

// Copied from RULES in backend/src/listings/listing-lifecycle.ts. This decides what to offer; the API enforces it.
const ALLOWED: Record<Exclude<ListingAction, "duplicate" | "delete">, ListingStatus[]> = {
  edit: ["DRAFT", "REJECTED", "ARCHIVED", "ACTIVE", "PENDING_REVIEW"],
  publish: ["DRAFT", "REJECTED", "ARCHIVED"],
  pause: ["ACTIVE", "PENDING_REVIEW"],
  markSold: ["ACTIVE"],
  renew: ["ACTIVE", "EXPIRED"],
};

export function listingActions(status: ListingStatus): ListingAction[] {
  // A listing removed by a moderator is closed to its owner.
  if (status === "REMOVED") return [];
  const allowed = (Object.keys(ALLOWED) as (keyof typeof ALLOWED)[]).filter((action) => ALLOWED[action].includes(status));
  return [...allowed, "duplicate", "delete"];
}

export const publishLabel = (status: ListingStatus) => (status === "ARCHIVED" ? "Resume" : status === "REJECTED" ? "Submit again" : "Publish");
