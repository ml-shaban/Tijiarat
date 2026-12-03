"use client";

import { RequireAuth } from "@tijiarat/shared/auth/require-auth";
import { useRealtimeConnection } from "@tijiarat/shared/realtime/socket";
import { useSignOut } from "@tijiarat/shared/session/use-sign-out";
import { cn } from "@tijiarat/shared/lib/utils";
import { Bell, Heart, List, LogOut, MessageSquare, Settings, ShieldCheck, UserPen, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/account", label: "Overview", icon: UserRound },
  { href: "/account/edit", label: "Edit profile", icon: UserPen },
  { href: "/account/listings", label: "My listings", icon: List },
  { href: "/account/favorites", label: "Favorites", icon: Heart },
  { href: "/account/messages", label: "Messages", icon: MessageSquare },
  { href: "/account/notifications", label: "Notifications", icon: Bell },
  { href: "/account/settings", label: "Settings", icon: Settings },
  { href: "/account/security", label: "Security", icon: ShieldCheck },
];

export function AccountShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const signOut = useSignOut("/");
  useRealtimeConnection();
  const item = "flex h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div className="mx-auto grid w-full max-w-6xl content-start gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[14rem_1fr]">
      <nav aria-label="Account" className="flex min-w-0 gap-1 overflow-x-auto lg:flex-col lg:self-start">
        {items.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={cn(item, pathname === href ? "bg-mint text-primary-hover" : "hover:bg-muted")}>
            <Icon className="size-4" aria-hidden /> {label}
          </Link>
        ))}
        <button type="button" onClick={() => void signOut()} className={cn(item, "text-muted-foreground hover:bg-muted")}><LogOut className="size-4" aria-hidden /> Sign out</button>
      </nav>
      <div className="min-w-0"><RequireAuth>{children}</RequireAuth></div>
    </div>
  );
}
