"use client";

import { config } from "@tijiarat/shared/config";
import { NotificationList } from "@tijiarat/shared/notifications/notification-list";

export function SellerNotifications() {
  return (
    <div className="grid max-w-3xl gap-5">
      <h1 className="font-display text-2xl font-bold">Notifications</h1>
      <NotificationList href={({ kind, id }) => (kind === "conversation" ? `/inbox?c=${id}` : kind === "ownListing" ? `/listings/${id}` : `${config.urls.web}/listing/${id}`)} />
    </div>
  );
}
