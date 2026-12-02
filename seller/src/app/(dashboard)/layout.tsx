"use client";

import { RequireAuth } from "@tijiarat/shared/auth/require-auth";
import { DashboardShell } from "@tijiarat/shared/layout/dashboard-shell";
import { navigation } from "@/config/navigation";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth minRole="USER">
      <DashboardShell product="Seller" items={navigation}>{children}</DashboardShell>
    </RequireAuth>
  );
}
