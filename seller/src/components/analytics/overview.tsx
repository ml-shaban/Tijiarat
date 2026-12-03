"use client";

import { useQuery } from "@tanstack/react-query";
import { userMessage } from "@tijiarat/shared/api/error";
import { EmptyState, ErrorState, PageLoading } from "@tijiarat/shared/layout/states";
import { timeAgo } from "@tijiarat/shared/lib/format";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { Card, CardContent } from "@tijiarat/shared/ui/card";
import { Skeleton } from "@tijiarat/shared/ui/skeleton";
import { List, Plus } from "lucide-react";
import Link from "next/link";
import { notifications } from "@/lib/api";
import { StatTiles, TopListings, useSellerSummary } from "./summary";
import { ViewsChart } from "./views-chart";

export function Overview({ analytics = false }: { analytics?: boolean }) {
  const summary = useSellerSummary();
  const data = summary.data;
  if (summary.isLoading) return <PageLoading />;
  if (!data) return <ErrorState title="Your numbers didn't load" description={userMessage(summary.error)} onRetry={() => void summary.refetch()} />;
  const create = <Button asChild><Link href="/listings/new"><Plus aria-hidden /> Create listing</Link></Button>;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">{analytics ? "Analytics" : "Overview"}</h1>
        {create}
      </div>
      {!data.total ? <EmptyState icon={<List />} title="You haven't listed anything yet" description="Your totals, views and recent activity show up here after your first listing." action={create} /> : (
        <>
          <StatTiles summary={data} />
          <ViewsChart />
          <div className="grid gap-5 lg:grid-cols-2">
            <TopListings title="Most viewed" items={data.topViewed} measure="views" empty="No views yet." />
            <TopListings title="Most favorited" items={data.topFavorited} measure="favorites" empty="Nobody has saved a listing yet." />
          </div>
          {analytics ? <p className="text-sm text-muted-foreground">For one listing&apos;s timeline, open it from <Link href="/listings" className="font-semibold text-primary hover:underline">My listings</Link>.</p> : <RecentActivity />}
        </>
      )}
    </div>
  );
}

function RecentActivity() {
  const user = useSession((s) => s.user);
  const recent = useQuery({ queryKey: ["notifications", user?.id, "recent"], queryFn: ({ signal }) => notifications.list({ page: 1, limit: 5 }, signal) });
  return (
    <Card>
      <CardContent className="grid gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold">Recent activity</h2>
          <Link href="/notifications" className="text-sm font-semibold text-primary hover:underline">See all</Link>
        </div>
        {recent.isLoading ? <Skeleton className="h-24" />
          : !recent.data ? <Alert>{userMessage(recent.error)}</Alert>
          : !recent.data.items.length ? <p className="text-sm text-muted-foreground">Nothing yet. Approvals, saves and expiries appear here.</p>
          : (
            <ul className="grid">
              {recent.data.items.map((n) => (
                <li key={n.id} className="flex flex-wrap justify-between gap-x-4 border-b border-border py-2 text-sm last:border-0">
                  <span className="min-w-0 break-words">{n.body}</span>
                  <time className="text-xs text-muted-foreground" dateTime={n.createdAt}>{timeAgo(n.createdAt)}</time>
                </li>
              ))}
            </ul>
          )}
      </CardContent>
    </Card>
  );
}
