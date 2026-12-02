"use client";

import { BadgeCheck, CircleDashed } from "lucide-react";
import { useSession } from "../auth/session-store";
import { roleLabel } from "../lib/permissions";
import { Avatar } from "../ui/avatar";
import { Badge } from "../ui/badge";
import { Card, CardContent } from "../ui/card";

/** The signed-in account as returned by GET /users/me. */
export function AccountSummary() {
  const user = useSession((s) => s.user);
  if (!user) return null;
  const rows = [
    { label: "Email", value: user.email, verified: user.emailVerified },
    { label: "Phone", value: user.phone, verified: user.phoneVerified },
  ];
  return (
    <Card>
      <CardContent className="grid gap-5">
        <div className="flex items-center gap-4">
          <Avatar name={user.fullName} src={user.avatarUrl} className="size-14 text-lg" />
          <div className="min-w-0">
            <p className="truncate font-display text-lg font-semibold">{user.fullName}</p>
            <div className="mt-1 flex flex-wrap gap-2">
              <Badge>{roleLabel[user.role]}</Badge>
              {user.status !== "ACTIVE" && <Badge className="bg-destructive/10 text-destructive">{user.status.toLowerCase()}</Badge>}
            </div>
          </div>
        </div>
        <dl className="grid gap-3 border-t border-border pt-4 text-sm">
          {rows.filter((r) => r.value).map((r) => (
            <div key={r.label} className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-muted-foreground">{r.label}</dt>
              <dd className="flex items-center gap-2 break-all">
                {r.value}
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  {r.verified ? <BadgeCheck className="size-4 text-primary" aria-hidden /> : <CircleDashed className="size-4" aria-hidden />}
                  {r.verified ? "Verified" : "Not verified"}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
