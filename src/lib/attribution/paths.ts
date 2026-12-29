/**
 * Paths where first-touch attribution must NOT be captured.
 * Admin, customer account, auth, and private booking flows are excluded so
 * an admin's browsing (or a customer's post-quote booking URL) never
 * becomes a new first-touch source.
 */
export function shouldSkipAttributionCapture(pathname: string): boolean {
  const path = pathname.split("?")[0]?.split("#")[0] ?? "";
  if (!path.startsWith("/")) return true;

  if (path === "/admin" || path.startsWith("/admin/")) return true;
  if (path === "/my" || path.startsWith("/my/")) return true;

  // Private booking surfaces (customer already has a quote / booking id).
  if (path === "/booking" || path.startsWith("/booking/")) return true;
  if (/^\/quote\/[^/]+\/booking(?:\/|$)/.test(path)) return true;

  // Auth-style routes outside /admin and /my if any are added later.
  if (path.startsWith("/auth/") || path === "/login" || path === "/signin") return true;

  return false;
}
