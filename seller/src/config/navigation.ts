import type { NavItem } from "@tijiarat/shared/layout/dashboard-shell";

export const navigation: NavItem[] = [
  { label: "Overview", icon: "overview", href: "/" },
  { label: "My listings", icon: "listings", href: "/listings" },
  { label: "Create listing", icon: "create", href: "/listings/new" },
  { label: "Analytics", icon: "analytics", href: "/analytics" },
  { label: "Inbox", icon: "inbox", href: "/inbox" },
  { label: "Favorites", icon: "favorites", href: "/favorites" },
  { label: "Notifications", icon: "notifications", href: "/notifications" },
  { label: "Profile", icon: "profile", href: "/profile" },
];
