"use client";

import { useQuery } from "@tanstack/react-query";
import { DashboardShell } from "@tijiarat/shared/layout/dashboard-shell";
import { useRealtime, useRealtimeConnection } from "@tijiarat/shared/realtime/socket";
import { useSession } from "@tijiarat/shared/session/session-store";
import { navigation } from "@/config/navigation";
import { chat, notifications } from "@/lib/api";

/** The signed-in frame: one live connection, and unread counts in the menu. */
export function SellerShell({ children }: { children: React.ReactNode }) {
  useRealtimeConnection();
  const userId = useSession((s) => s.user?.id);
  const connected = useRealtime((s) => s.connected);
  const refetchInterval = connected ? (false as const) : 60_000;
  const messages = useQuery({ queryKey: ["chat-unread", userId], queryFn: ({ signal }) => chat.unreadCount(signal), refetchInterval });
  const unread = useQuery({ queryKey: ["notification-unread", userId], queryFn: ({ signal }) => notifications.unreadCount(signal), refetchInterval });
  const badges: Record<string, number | undefined> = { "/inbox": messages.data?.unreadMessages, "/notifications": unread.data?.unread };
  return (
    <DashboardShell product="Seller" accountHref="/profile" items={navigation.map((item) => ({ ...item, badge: item.href ? badges[item.href] : undefined }))}>
      {children}
    </DashboardShell>
  );
}
