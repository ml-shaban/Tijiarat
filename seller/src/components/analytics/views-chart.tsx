"use client";

import { useQuery } from "@tanstack/react-query";
import { userMessage } from "@tijiarat/shared/api/error";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { Card, CardContent } from "@tijiarat/shared/ui/card";
import { Skeleton } from "@tijiarat/shared/ui/skeleton";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { listings } from "@/lib/api";

const RANGES = [7, 30, 90] as const;
// The API sends calendar dates in Pakistan; formatting them as UTC keeps them from shifting in other time zones.
const day = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const count = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "view" : "views"}`;

/** One series, so the title names it and there is no legend. The table is the same data without hovering. */
export function ViewsChart({ listingId, title = "Views over time" }: { listingId?: string; title?: string }) {
  const user = useSession((s) => s.user);
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [table, setTable] = useState(false);
  const result = useQuery({ queryKey: ["seller-views", user?.id, days, listingId ?? "all"], queryFn: ({ signal }) => listings.dailyViews(days, listingId, signal) });

  return (
    <Card>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">{title}</h2>
            <p className="text-sm text-muted-foreground">{result.data ? `${count(result.data.total)} in the last ${days} days` : `Last ${days} days`}</p>
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Time range">
            {RANGES.map((r) => <Button key={r} size="sm" variant={days === r ? "mint" : "ghost"} aria-pressed={days === r} onClick={() => setDays(r)}>{r} days</Button>)}
            <Button size="sm" variant="ghost" aria-pressed={table} onClick={() => setTable(!table)}>{table ? "Chart" : "Table"}</Button>
          </div>
        </div>
        {result.isLoading ? <Skeleton className="h-56" />
          : !result.data ? <Alert>{userMessage(result.error)}</Alert>
          : table ? (
            <div className="max-h-56 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-card text-left text-muted-foreground"><tr><th scope="col" className="py-1 font-semibold">Date</th><th scope="col" className="py-1 text-right font-semibold">Views</th></tr></thead>
                <tbody>{[...result.data.points].reverse().map((p) => <tr key={p.date} className="border-t border-border"><td className="py-1">{day(p.date)}</td><td className="py-1 text-right tabular-nums">{p.views}</td></tr>)}</tbody>
              </table>
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={result.data.points} margin={{ top: 4, right: 4, bottom: 0, left: -16 }} barCategoryGap={2}>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="date" tickFormatter={day} tickLine={false} axisLine={{ stroke: "var(--input)" }} tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} minTickGap={24} />
                  <YAxis allowDecimals={false} domain={[0, (max: number) => Math.max(4, max)]} tickLine={false} axisLine={false} width={48} tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} />
                  <Tooltip cursor={{ fill: "var(--muted)" }} content={({ active, payload }) => {
                    const point = payload?.[0]?.payload as { date: string; views: number } | undefined;
                    if (!active || !point) return null;
                    return <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm shadow-popover"><p className="font-semibold">{count(point.views)}</p><p className="text-muted-foreground">{day(point.date)}</p></div>;
                  }} />
                  <Bar dataKey="views" fill="var(--chart)" radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        <p className="text-xs text-muted-foreground">A visitor counts once per listing every half hour. Your own visits aren&apos;t counted.</p>
      </CardContent>
    </Card>
  );
}
