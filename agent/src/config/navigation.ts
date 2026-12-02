import type { NavItem } from "@tijiarat/shared/layout/dashboard-shell";

export const navigation: NavItem[] = [
  { label: "Overview", icon: "overview", href: "/" },
  { label: "Listing monitoring", icon: "listings", permission: "listings.moderate" },
  { label: "Reports", icon: "reports", permission: "reports.manage" },
  { label: "Users", icon: "users", permission: "users.view" },
  { label: "Moderation history", icon: "history", permission: "moderation.history" },
  { label: "Inbox", icon: "inbox" },
];
