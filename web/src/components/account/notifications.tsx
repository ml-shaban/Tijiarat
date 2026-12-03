"use client";

import { Title } from "@tijiarat/shared/account/section";
import { config } from "@tijiarat/shared/config";
import { NotificationList } from "@tijiarat/shared/notifications/notification-list";

export function Notifications() {
  return (
    <div className="grid gap-5">
      <Title>Notifications</Title>
      <NotificationList href={({ kind, id }) => (kind === "conversation" ? `/account/messages?c=${id}` : kind === "ownListing" ? `${config.urls.seller}/listings/${id}` : `/listing/${id}`)} />
    </div>
  );
}
