/**
 * Shared active-route matching for portal navigation.
 * Nested detail pages (e.g. /admin/requests/[id]) highlight their parent nav item.
 */

export type NavMatchMode = "exact" | "prefix" | "admin-schedule" | "customer-home";

export interface NavMatchRule {
  href: string;
  /** How pathname matching works. Defaults to prefix for nested routes. */
  match?: NavMatchMode;
}

/**
 * Returns true when `pathname` should highlight the nav item for `href`.
 *
 * Special cases:
 * - Admin Schedule lives at `/admin` and also covers `/admin/visits/*`
 *   (visit detail), without matching every other `/admin/...` section.
 * - Customer Home is exact `/my` only (not every `/my/...` child).
 */
export function isNavItemActive(pathname: string, rule: NavMatchRule): boolean {
  const match = rule.match ?? "prefix";
  const href = rule.href;

  if (match === "exact") {
    return pathname === href;
  }

  if (match === "admin-schedule") {
    return pathname === "/admin" || pathname.startsWith("/admin/visits/") || pathname === "/admin/visits";
  }

  if (match === "customer-home") {
    return pathname === "/my";
  }

  // prefix (default): exact or nested under href/
  if (pathname === href) return true;
  if (!href.endsWith("/") && pathname.startsWith(`${href}/`)) return true;
  return false;
}

/** First matching item wins — callers should order more-specific routes first when needed. */
export function findActiveNavItem<T extends NavMatchRule>(pathname: string, items: readonly T[]): T | undefined {
  return items.find((item) => isNavItemActive(pathname, item));
}
