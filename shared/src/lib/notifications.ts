import type { AppNotification, NotificationType } from "../types/marketplace";

export const notificationTypeLabel: Record<NotificationType, string> = {
  NEW_MESSAGE: "New messages",
  LISTING_APPROVED: "A listing of mine is approved",
  LISTING_REJECTED: "A listing of mine is rejected",
  LISTING_REMOVED: "A listing of mine is removed",
  LISTING_EXPIRED: "A listing of mine expires",
  LISTING_FAVORITED: "Someone saves my listing",
  FAVORITE_PRICE_DROP: "Price drops on saved items",
  FAVORITE_SOLD: "Saved items are sold",
  REVIEW_RECEIVED: "I receive a review",
  SYSTEM: "Account and safety notices",
};

/** Which of the viewer's own screens a notification is about, if any. */
export function notificationTarget(n: Pick<AppNotification, "type" | "data">): { kind: "ownListing" | "listing" | "conversation"; id: string } | null {
  const { listingId, conversationId } = n.data ?? {};
  if (conversationId) return { kind: "conversation", id: conversationId };
  if (!listingId) return null;
  // The two favourite types are about somebody else's listing.
  return { kind: n.type === "FAVORITE_PRICE_DROP" || n.type === "FAVORITE_SOLD" ? "listing" : "ownListing", id: listingId };
}
