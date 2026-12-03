"use client";

import { Title } from "@tijiarat/shared/account/section";
import { Inbox } from "@tijiarat/shared/chat/inbox";

export function Messages() {
  return (
    <div className="grid gap-4">
      <Title>Messages</Title>
      <Inbox listingHref={(c) => (c.listing.available ? `/listing/${c.listing.slug}` : null)} />
    </div>
  );
}
