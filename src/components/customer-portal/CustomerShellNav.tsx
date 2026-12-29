"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { signOutAction } from "@/lib/customer-portal/actions/auth-actions";
import { CUSTOMER_NAV_ITEMS, getCustomerPageTitle } from "@/lib/customer-portal/nav-items";
import { isNavItemActive } from "@/lib/nav/active-path";
import {
  CUSTOMER_DESKTOP_MIN_WIDTH_PX,
  isPortalMenuOpen,
  menuPathAfterPathnameChange,
  menuPathAfterViewportChange,
  shouldUseCustomerDropdown,
  toggleMenuPath,
} from "@/lib/nav/portal-nav-chrome";
import { ChevronDownIcon, CustomerNavIcon, ProfileIcon, SignOutIcon } from "@/components/nav/OutlineIcons";

function itemClass(active: boolean): string {
  return [
    "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
    active ? "bg-primary/15 text-foreground" : "text-muted hover:bg-background-alt hover:text-foreground",
  ].join(" ");
}

function DesktopTabs() {
  const pathname = usePathname() ?? "";

  return (
    <div className="hidden items-center gap-4 lg:flex">
      <span className="shrink-0 text-sm font-semibold text-foreground">My CleanPerfecto</span>
      <nav aria-label="My account" className="flex flex-wrap items-center gap-1">
        {CUSTOMER_NAV_ITEMS.map((item) => {
          const active = isNavItemActive(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={[
                "inline-flex min-h-11 items-center rounded-md px-3 py-1.5 text-sm font-medium",
                active ? "bg-primary/15 text-foreground" : "text-muted hover:bg-background-alt hover:text-foreground",
              ].join(" ")}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      <form action={signOutAction} className="ml-auto">
        <button type="submit" className="inline-flex min-h-11 items-center text-sm font-medium text-muted hover:text-foreground">
          Sign out
        </button>
      </form>
    </div>
  );
}

/**
 * Compact customer account navigation: mobile disclosure showing the current
 * section when collapsed; desktop horizontal tabs when they fit.
 */
export default function CustomerShellNav() {
  const pathname = usePathname() ?? "";
  const pageTitle = getCustomerPageTitle(pathname);
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const [pathForMenu, setPathForMenu] = useState(pathname);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  if (pathForMenu !== pathname) {
    setPathForMenu(pathname);
    setMenuPath(menuPathAfterPathnameChange(menuPath, pathForMenu, pathname));
  }

  const open = isPortalMenuOpen(menuPath, pathname);
  const close = useCallback(() => setMenuPath(null), []);
  const toggle = useCallback(() => setMenuPath((current) => toggleMenuPath(current, pathname)), [pathname]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(`(min-width: ${CUSTOMER_DESKTOP_MIN_WIDTH_PX}px)`);
    const sync = () => {
      if (!media.matches) return;
      setMenuPath((current) => menuPathAfterViewportChange(current, CUSTOMER_DESKTOP_MIN_WIDTH_PX, shouldUseCustomerDropdown));
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenuPath(null);
        buttonRef.current?.focus();
      }
    };

    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (target && rootRef.current && !rootRef.current.contains(target)) {
        setMenuPath(null);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface print:hidden">
      <div className="mx-auto max-w-6xl px-4 py-2 sm:px-6">
        <div className="lg:hidden" ref={rootRef}>
          <div className="mb-2 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-foreground">CleanPerfecto</p>
              <p className="text-xs text-muted">My Account</p>
            </div>
            <span className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-muted" aria-hidden="true">
              <ProfileIcon />
            </span>
          </div>

          <button
            ref={buttonRef}
            type="button"
            className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-left text-sm font-medium text-foreground hover:bg-background-alt"
            aria-expanded={open}
            aria-controls={listId}
            aria-label={`Account menu, current section ${pageTitle}`}
            onClick={toggle}
          >
            <span className="truncate">{pageTitle}</span>
            <span className={["text-muted transition-transform", open ? "rotate-180" : ""].join(" ")}>
              <ChevronDownIcon />
            </span>
          </button>

          {open ? (
            <div
              id={listId}
              className="mt-2 flex max-h-[calc(100dvh-11rem)] flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-sm"
            >
              <nav aria-label="My account" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
                <ul className="space-y-0.5">
                  {CUSTOMER_NAV_ITEMS.map((item) => {
                    const active = isNavItemActive(pathname, item);
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          className={itemClass(active)}
                          onClick={close}
                        >
                          <span className={active ? "text-primary" : "text-muted"}>
                            <CustomerNavIcon id={item.icon} />
                          </span>
                          {item.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </nav>
              <div className="shrink-0 border-t border-border p-2">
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
          ) : null}
        </div>

        <DesktopTabs />
      </div>
    </header>
  );
}
