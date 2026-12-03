import { chatApi } from "@tijiarat/shared/api/chat.api";
import { ApiError, userMessage } from "@tijiarat/shared/api/error";
import { listingsApi } from "@tijiarat/shared/api/listings.api";
import { notificationsApi } from "@tijiarat/shared/api/notifications.api";
import { api } from "@tijiarat/shared/session/session-client";

export const listings = listingsApi(api);
export const chat = chatApi(api);
export const notifications = notificationsApi(api);

/** The API's per-field reasons when it gave any ("Add at least 1 photo"), otherwise the general message. */
export function reason(error: unknown): string {
  const fields = error instanceof ApiError ? error.fieldErrors.flatMap((f) => f.messages) : [];
  return fields.length ? fields.join(". ") : userMessage(error);
}

/** Everything that shows listing data, to refetch after a change. */
export const LISTING_KEYS = ["my-listings", "seller-summary", "listing", "listing-stats"];
