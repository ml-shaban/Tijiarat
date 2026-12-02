import { AccountSummary } from "@tijiarat/shared/layout/account-summary";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Overview" };

export default function Overview() {
  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="font-display text-2xl font-bold">Overview</h1>
        <p className="max-w-prose text-muted-foreground">Listing totals, views and recent activity will appear here once the seller tools are built.</p>
      </div>
      <div className="max-w-xl"><AccountSummary /></div>
    </div>
  );
}
