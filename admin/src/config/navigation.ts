import type { NavItem } from "@tijiarat/shared/layout/dashboard-shell";

export const navigation: NavItem[] = [
  { label: "Overview", icon: "overview", href: "/", permission: "dashboard.view" },
  { label: "Analytics", icon: "analytics", permission: "analytics.view" },
  { label: "Users", icon: "users", permission: "users.view" },
  { label: "Listings", icon: "listings", permission: "listings.moderate" },
  { label: "Staff", icon: "staff", permission: "users.changeRole" },
  { label: "Categories", icon: "categories", permission: "categories.manage" },
  { label: "Locations", icon: "locations", permission: "locations.manage" },
  { label: "Reports", icon: "reports", permission: "reports.manage" },
  { label: "Settings", icon: "settings", permission: "settings.manage" },
  { label: "Audit logs", icon: "audit", permission: "audit.view" },
];
