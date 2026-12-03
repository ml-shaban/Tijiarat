"use client";

import { Inbox } from "@tijiarat/shared/chat/inbox";
import { config } from "@tijiarat/shared/config";

export function SellerInbox() {
  return (
    <div className="grid gap-4">
      <h1 className="font-display text-2xl font-bold">Inbox</h1>
      <Inbox defaultRole="selling" listingHref={(c) => (c.role === "seller" ? `/listings/${c.listing.id}` : c.listing.available ? `${config.urls.web}/listing/${c.listing.slug}` : null)} />
    </div>
  );
}
