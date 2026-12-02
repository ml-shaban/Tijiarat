"use client";

import { LogOut, UserRound } from "lucide-react";
import Link from "next/link";
import { useSignOut } from "../auth/use-sign-out";
import { useSession } from "../auth/session-store";
import { roleLabel } from "../lib/permissions";
import { Avatar } from "../ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "../ui/dropdown-menu";

export function UserMenu({ accountHref, signOutTo }: { accountHref?: string; signOutTo?: string }) {
  const user = useSession((s) => s.user);
  const signOut = useSignOut(signOutTo);
  if (!user) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Account menu">
        <Avatar name={user.fullName} src={user.avatarUrl} />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <div className="px-3 py-2">
          <p className="text-sm font-semibold">{user.fullName}</p>
          <p className="text-xs text-muted-foreground">{user.email ?? user.phone} ({roleLabel[user.role]})</p>
        </div>
        <DropdownMenuSeparator />
        {accountHref && (
          <DropdownMenuItem asChild>
            <Link href={accountHref}><UserRound aria-hidden /> My account</Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => void signOut()}><LogOut aria-hidden /> Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
