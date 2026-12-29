/**
 * Shared display/interaction rules for portal (admin + customer) chrome.
 * Kept pure so interaction behavior can be unit-tested without a DOM harness.
 */

/** Admin horizontal nav starts here — below this, use the hamburger drawer. */
export const ADMIN_DESKTOP_MIN_WIDTH_PX = 1280;

/** Customer horizontal tabs start here (unchanged from prior lg breakpoint). */
export const CUSTOMER_DESKTOP_MIN_WIDTH_PX = 1024;

export function shouldUseAdminDrawer(viewportWidthPx: number): boolean {
  return viewportWidthPx < ADMIN_DESKTOP_MIN_WIDTH_PX;
}

export function shouldUseCustomerDropdown(viewportWidthPx: number): boolean {
  return viewportWidthPx < CUSTOMER_DESKTOP_MIN_WIDTH_PX;
}

/**
 * Whether the disclosure/drawer is open for the current route.
 * Open only when the stored path still matches — a pathname change alone
 * is not enough to reopen after Back/Forward; callers must also clear the
 * stored path when the pathname changes (see `menuPathAfterPathnameChange`).
 */
export function isPortalMenuOpen(menuPath: string | null, pathname: string): boolean {
  return menuPath !== null && menuPath === pathname;
}

/**
 * When the pathname changes, always clear the open menu so browser
 * Back/Forward never reopens a previously opened drawer/dropdown.
 */
export function menuPathAfterPathnameChange(
  menuPath: string | null,
  previousPathname: string,
  nextPathname: string
): string | null {
  if (previousPathname === nextPathname) return menuPath;
  return null;
}

/**
 * When the viewport crosses into the desktop layout, force the menu closed
 * so body scroll lock and the drawer cannot linger off-screen.
 */
export function menuPathAfterViewportChange(
  menuPath: string | null,
  viewportWidthPx: number,
  usesDrawerAtWidth: (width: number) => boolean
): string | null {
  if (menuPath === null) return null;
  if (!usesDrawerAtWidth(viewportWidthPx)) return null;
  return menuPath;
}

/** Toggle: open for this pathname, or close if already open on it. */
export function toggleMenuPath(menuPath: string | null, pathname: string): string | null {
  return menuPath === pathname ? null : pathname;
}
