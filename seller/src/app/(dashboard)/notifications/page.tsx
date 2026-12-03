import type { Metadata } from "next";
import { SellerNotifications } from "@/components/notifications";

export const metadata: Metadata = { title: "Notifications" };

export default function Page() {
  return <SellerNotifications />;
}
