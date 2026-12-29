import { findActiveNavItem, type NavMatchMode } from "@/lib/nav/active-path";
import type { AdminCapability } from "@/lib/admin/rbac/capabilities";
import { hasCapability } from "@/lib/admin/rbac/capabilities";

export type AdminNavIconId =
  | "schedule"
  | "requests"
  | "quotes"
  | "agreed-quotes"
  | "packages"
  | "cleaners"
  | "availability"
  | "google-reviews"
  | "referrals"
  | "sign-out";

export interface AdminNavItem {
  href: string;
  label: string;
  icon: AdminNavIconId;
  match?: NavMatchMode;
  /**
   * Optional capability gate. When set, the link is shown only if the
   * admin role has that capability. Existing layout showed every link to
   * every admin — leave unset to preserve that visibility.
   */
  capability?: AdminCapability;
}

export interface AdminNavGroup {
  id: string;
  label: string;
  items: readonly AdminNavItem[];
}

/**
 * Grouped admin destinations — labels and hrefs match the previous flat
 * NAV_ITEMS in the protected layout. Order within groups follows the planner.
 */
export const ADMIN_NAV_GROUPS: readonly AdminNavGroup[] = [
  {
    id: "daily-work",
    label: "Daily work",
    items: [
      { href: "/admin", label: "Schedule", icon: "schedule", match: "admin-schedule" },
      { href: "/admin/requests", label: "Requests", icon: "requests" },
    ],
  },
  {
    id: "sales",
    label: "Sales",
    items: [
      { href: "/admin/quotes", label: "Quotes", icon: "quotes" },
      { href: "/admin/agreed-quotes", label: "Agreed Quotes", icon: "agreed-quotes" },
      { href: "/admin/packages", label: "Packages", icon: "packages" },
    ],
  },
  {
    id: "team",
    label: "Team",
    items: [
      { href: "/admin/cleaners", label: "Cleaners", icon: "cleaners" },
      { href: "/admin/availability", label: "Availability", icon: "availability" },
    ],
  },
  {
    id: "growth",
    label: "Growth",
    items: [
      { href: "/admin/google-reviews", label: "Google Reviews", icon: "google-reviews" },
      { href: "/admin/referrals", label: "Referrals", icon: "referrals" },
    ],
  },
] as const;

/** Flat list for active-title lookup and desktop horizontal nav. */
export function flattenAdminNavItems(groups: readonly AdminNavGroup[] = ADMIN_NAV_GROUPS): AdminNavItem[] {
  return groups.flatMap((group) => [...group.items]);
}

/**
 * Filters groups/items by optional capability gates. Items without a
 * capability remain visible for every admin role (current production behavior).
 */
export function filterAdminNavGroups(role: string, groups: readonly AdminNavGroup[] = ADMIN_NAV_GROUPS): AdminNavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => (item.capability ? hasCapability(role, item.capability) : true)),
    }))
    .filter((group) => group.items.length > 0);
}

export function getAdminPageTitle(pathname: string, role: string): string {
  const items = flattenAdminNavItems(filterAdminNavGroups(role));
  return findActiveNavItem(pathname, items)?.label ?? "Admin";
}
