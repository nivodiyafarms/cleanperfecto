"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from "react";
import { signOutAction } from "@/lib/admin/actions/auth-actions";
import {
  filterAdminNavGroups,
  flattenAdminNavItems,
  getAdminPageTitle,
  type AdminNavGroup,
} from "@/lib/admin/nav-items";
import { isNavItemActive } from "@/lib/nav/active-path";
import { getFocusableElements, trapTabKey } from "@/lib/nav/focusable";
import {
  ADMIN_DESKTOP_MIN_WIDTH_PX,
  isPortalMenuOpen,
  menuPathAfterPathnameChange,
  menuPathAfterViewportChange,
  shouldUseAdminDrawer,
} from "@/lib/nav/portal-nav-chrome";
import { restoreFocusTo } from "@/lib/nav/restore-focus";
import { AdminNavIcon, CloseIcon, MenuIcon, SignOutIcon } from "@/components/nav/OutlineIcons";

interface AdminShellNavProps {
  /** Admin role from requireAdmin() — used for optional capability-gated links. */
  role: string;
}

function linkClass(active: boolean): string {
  return [
    "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
    active ? "bg-primary/15 text-foreground" : "text-muted hover:bg-background-alt hover:text-foreground",
  ].join(" ");
}

function DesktopNav({ groups }: { groups: readonly AdminNavGroup[] }) {
  const pathname = usePathname() ?? "";
  const items = flattenAdminNavItems(groups);

  return (
    <div className="hidden items-center gap-4 xl:flex">
      <span className="shrink-0 text-sm font-semibold text-foreground">CleanPerfecto Admin</span>
      <nav aria-label="Admin" className="flex flex-nowrap items-center gap-1">
        {items.map((item) => {
          const active = isNavItemActive(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={[
                "inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium",
                active ? "bg-primary/15 text-foreground" : "text-muted hover:bg-background-alt hover:text-foreground",
              ].join(" ")}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      <form action={signOutAction} className="ml-auto shrink-0">
        <button type="submit" className="inline-flex min-h-11 items-center text-sm font-medium text-muted hover:text-foreground">
          Sign out
        </button>
      </form>
    </div>
  );
}

function DrawerNav({
  open,
  onClose,
  groups,
  titleId,
  restoreFocusRef,
}: {
  open: boolean;
  onClose: () => void;
  groups: readonly AdminNavGroup[];
  titleId: string;
  restoreFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  const pathname = usePathname() ?? "";
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;

    const hamburger = restoreFocusRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      trapTabKey(event, panel);
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      restoreFocusTo(hamburger);
    };
  }, [open, onClose, restoreFocusRef]);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Node && !panel.contains(event.target)) {
        getFocusableElements(panel)[0]?.focus();
      }
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [open]);

  if (!open) return null;

  return (
    <div className="xl:hidden">
      <div className="fixed inset-0 z-40 bg-foreground/40" aria-hidden="true" onClick={onClose} />

      <div
        ref={panelRef}
        id="admin-nav-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="fixed inset-y-0 left-0 z-50 flex w-[min(20rem,85vw)] max-w-[85vw] flex-col border-r border-border bg-surface shadow-lg"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <p id={titleId} className="text-sm font-semibold text-foreground">
              CleanPerfecto
            </p>
            <p className="text-xs text-muted">Admin Portal</p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted hover:bg-background-alt hover:text-foreground"
            aria-label="Close navigation menu"
          >
            <CloseIcon />
          </button>
        </div>

        <nav aria-label="Admin" className="flex-1 overflow-y-auto overscroll-contain px-3 py-3">
          <ul className="space-y-5">
            {groups.map((group) => (
              <li key={group.id}>
                <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{group.label}</p>
                <ul className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = isNavItemActive(pathname, item);
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          className={linkClass(active)}
                          onClick={onClose}
                        >
                          <span className={active ? "text-primary" : "text-muted"}>
                            <AdminNavIcon id={item.icon} />
                          </span>
                          {item.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </nav>

        <div className="border-t border-border p-3">
          <form action={signOutAction}>
            <button
              type="submit"
              className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted hover:bg-background-alt hover:text-foreground"
            >
              <SignOutIcon />
              Sign out
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

/**
 * Sticky admin header: compact page-title + hamburger below 1280px (drawer),
 * horizontal links at xl+. Role is passed from the server layout so
 * capability-gated links stay in sync with RBAC without client auth.
 */
export default function AdminShellNav({ role }: AdminShellNavProps) {
  const pathname = usePathname() ?? "";
  const groups = filterAdminNavGroups(role);
  const pageTitle = getAdminPageTitle(pathname, role);
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const [pathForMenu, setPathForMenu] = useState(pathname);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  // Clear open state whenever the route changes (Back/Forward included).
  if (pathForMenu !== pathname) {
    setPathForMenu(pathname);
    setMenuPath(menuPathAfterPathnameChange(menuPath, pathForMenu, pathname));
  }

  const open = isPortalMenuOpen(menuPath, pathname);

  const close = useCallback(() => setMenuPath(null), []);
  const openMenu = useCallback(() => setMenuPath(pathname), [pathname]);

  // Close the drawer (and release body scroll via DrawerNav cleanup) when
  // the viewport crosses into the desktop horizontal-nav layout.
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(`(min-width: ${ADMIN_DESKTOP_MIN_WIDTH_PX}px)`);
    const sync = () => {
      if (!media.matches) return;
      setMenuPath((current) => menuPathAfterViewportChange(current, ADMIN_DESKTOP_MIN_WIDTH_PX, shouldUseAdminDrawer));
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-border bg-surface print:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2 sm:px-6">
          <div className="flex w-full items-center gap-2 xl:hidden">
            <button
              ref={menuButtonRef}
              type="button"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-foreground hover:bg-background-alt"
              aria-label="Open navigation menu"
              aria-expanded={open}
              aria-controls="admin-nav-drawer"
              onClick={openMenu}
            >
              <MenuIcon />
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold text-foreground">{pageTitle}</p>
              <p className="truncate text-xs text-muted">CleanPerfecto Admin</p>
            </div>
          </div>

          <div className="hidden w-full xl:block">
            <DesktopNav groups={groups} />
          </div>
        </div>
      </header>

      <DrawerNav open={open} onClose={close} groups={groups} titleId={titleId} restoreFocusRef={menuButtonRef} />
    </>
  );
}
