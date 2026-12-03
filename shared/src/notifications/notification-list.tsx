"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { userMessage } from "../api/error";
import { notificationsApi } from "../api/notifications.api";
import { api } from "../auth/session-client";
import { useSession } from "../auth/session-store";
import { EmptyState, ErrorState } from "../layout/states";
import { timeAgo } from "../lib/format";
import { notificationTarget } from "../lib/notifications";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { Pager } from "../ui/pager";
import { Skeleton } from "../ui/skeleton";

const notifications = notificationsApi(api);

export type NotificationTarget = NonNullable<ReturnType<typeof notificationTarget>>;

/** `href` maps what a notification is about to a screen of the current app. */
export function NotificationList({ href }: { href: (target: NotificationTarget) => string | null }) {
  const user = useSession((s) => s.user);
  const queries = useQueryClient();
  const [unread, setUnread] = useState(false);
  const [page, setPage] = useState(1);
  const result = useQuery({
    queryKey: ["notifications", user?.id, unread, page],
    queryFn: ({ signal }) => notifications.list({ page, limit: 20, unread }, signal),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const act = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSettled: () => ["notifications", "notification-unread"].forEach((key) => void queries.invalidateQueries({ queryKey: [key] })),
    onError: (error) => toast.error(userMessage(error)),
  });

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1" role="group" aria-label="Show notifications">
          {[false, true].map((v) => <Button key={String(v)} size="sm" variant={unread === v ? "mint" : "ghost"} aria-pressed={unread === v} onClick={() => { setUnread(v); setPage(1); }}>{v ? "Unread" : "All"}</Button>)}
        </div>
        <Button variant="outline" size="sm" disabled={act.isPending || !result.data?.items.length} onClick={() => act.mutate(() => notifications.markAllRead())}><CheckCheck aria-hidden /> Mark all as read</Button>
      </div>
      {result.isLoading ? <div className="grid gap-2"><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
        : result.isError && !result.data ? <ErrorState title="Notifications didn't load" description={userMessage(result.error)} onRetry={() => void result.refetch()} />
        : !result.data?.items.length ? <EmptyState icon={<Bell />} title={unread ? "You're all caught up" : "No notifications yet"} />
        : (
          <ul className="overflow-hidden rounded-xl border border-border bg-card">
            {result.data.items.map((n) => {
              const target = notificationTarget(n);
              const link = target && href(target);
              const markRead = () => { if (!n.read) act.mutate(() => notifications.markRead(n.id)); };
              return (
                <li key={n.id} className={cn("flex items-start gap-3 border-b border-border p-4 last:border-0", !n.read && "bg-mint/30")}>
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")} aria-hidden />
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <p className="text-sm font-semibold">{n.title}{!n.read && <span className="sr-only"> (unread)</span>}</p>
                    <p className="break-words text-sm text-muted-foreground">{n.body}</p>
                    <p className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                      <time dateTime={n.createdAt}>{timeAgo(n.createdAt)}</time>
                      {link && <Link href={link} onClick={markRead} className="font-semibold text-primary hover:underline">Open</Link>}
                      {!n.read && <button type="button" className="font-semibold text-primary hover:underline" onClick={markRead}>Mark as read</button>}
                    </p>
                  </div>
                  <Button variant="ghost" size="icon" className="size-9 shrink-0" aria-label={`Delete notification: ${n.title}`} onClick={() => act.mutate(() => notifications.remove(n.id))}><Trash2 aria-hidden /></Button>
                </li>
              );
            })}
          </ul>
        )}
      {result.data && <Pager page={page} totalPages={result.data.meta.totalPages} onPage={setPage} />}
    </div>
  );
}
