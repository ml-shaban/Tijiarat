"use client";

import {
  BarChart3, Bell, ChevronsLeft, ChevronsRight, FileClock, FolderTree, Heart, History, LayoutDashboard, List, MapPin, Menu,
  MessageSquare, PlusCircle, Settings, ShieldAlert, UserCog, UserRound, Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useSession } from "../auth/session-store";
import { can, type Permission } from "../lib/permissions";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { Sheet, SheetContent, SheetTrigger } from "../ui/sheet";
import { Logo } from "./logo";
import { UserMenu } from "./user-menu";

const ICONS = {
  overview: LayoutDashboard, listings: List, create: PlusCircle, analytics: BarChart3, inbox: MessageSquare, favorites: Heart,
  profile: UserRound, notifications: Bell, reports: ShieldAlert, users: Users, history: History, staff: UserCog,
  categories: FolderTree, locations: MapPin, settings: Settings, audit: FileClock,
};

export interface NavItem {
  label: string;
  icon: keyof typeof ICONS;
  /** Omit until the page exists; the item then shows as upcoming instead of linking to a 404. */
  href?: string;
  permission?: Permission;
}

const useSidebar = create<{ collapsed: boolean; toggle: () => void }>()(
  persist((set) => ({ collapsed: false, toggle: () => set((s) => ({ collapsed: !s.collapsed })) }), { name: "tj-sidebar" }),
);

function Navigation({ items, collapsed, onNavigate }: { items: NavItem[]; collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const role = useSession((s) => s.user?.role);
  return (
    <nav aria-label="Dashboard">
      <ul className="grid gap-1">
        {items.filter((item) => !item.permission || (role && can(role, item.permission))).map(({ label, icon, href }) => {
          const Icon = ICONS[icon];
          const active = href === pathname;
          const classes = cn("flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium", collapsed && "justify-center px-0");
          const content = (
            <>
              <Icon className="size-[18px] shrink-0" aria-hidden />
              <span className={cn(collapsed && "sr-only")}>{label}</span>
              {!href && !collapsed && <span className="ml-auto text-xs">Soon</span>}
            </>
          );
          return (
            <li key={label} title={collapsed ? label : undefined}>
              {href ? (
                <Link href={href} onClick={onNavigate} aria-current={active ? "page" : undefined}
                  className={cn(classes, "outline-none focus-visible:ring-2 focus-visible:ring-ring", active ? "bg-mint text-primary-hover" : "text-foreground hover:bg-muted")}>
                  {content}
                </Link>
              ) : (
                <span aria-disabled className={cn(classes, "text-muted-foreground/70")}>{content}</span>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function DashboardShell({ product, items, accountHref, children }: { product: string; items: NavItem[]; accountHref?: string; children: React.ReactNode }) {
  const { collapsed, toggle } = useSidebar();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-dvh bg-surface">
      <aside className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col gap-5 border-r border-border bg-card p-3 lg:flex", collapsed ? "w-[68px]" : "w-64")}>
        <Link href="/" className="flex h-10 items-center overflow-hidden px-1" aria-label={`Tijiarat ${product} home`}>
          <Logo className={cn(collapsed && "[&>span:not(:first-child)]:hidden")} />
        </Link>
        <div className="flex-1 overflow-y-auto"><Navigation items={items} collapsed={collapsed} /></div>
        <Button variant="ghost" size="sm" onClick={toggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <ChevronsRight aria-hidden /> : <><ChevronsLeft aria-hidden /> Collapse</>}
        </Button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-card px-4 sm:px-6">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu"><Menu aria-hidden /></Button>
            </SheetTrigger>
            <SheetContent title={product}><Navigation items={items} onNavigate={() => setOpen(false)} /></SheetContent>
          </Sheet>
          <p className="font-display font-semibold">{product}</p>
          <div className="ml-auto"><UserMenu accountHref={accountHref} /></div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
