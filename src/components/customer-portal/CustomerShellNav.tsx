"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { signOutAction } from "@/lib/customer-portal/actions/auth-actions";
import { CUSTOMER_NAV_ITEMS, getCustomerPageTitle } from "@/lib/customer-portal/nav-items";
import { isNavItemActive } from "@/lib/nav/active-path";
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
 * Compact customer account navigation: mobile dropdown showing the current
 * section when collapsed; desktop horizontal tabs when they fit.
 */
export default function CustomerShellNav() {
  const pathname = usePathname() ?? "";
  const pageTitle = getCustomerPageTitle(pathname);
  // Open only while still on the path that opened the menu — navigation
  // away closes it without an effect.
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const open = menuPath === pathname;
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const close = useCallback(() => setMenuPath(null), []);
  const toggle = useCallback(() => setMenuPath((current) => (current === pathname ? null : pathname)), [pathname]);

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
        {/* Mobile */}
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
              role="menu"
              aria-label="Account destinations"
              className="mt-2 overflow-hidden rounded-xl border border-border bg-surface shadow-sm"
            >
              <nav aria-label="My account">
                <ul className="max-h-[min(70vh,28rem)] space-y-0.5 overflow-y-auto overscroll-contain p-2">
                  {CUSTOMER_NAV_ITEMS.map((item) => {
                    const active = isNavItemActive(pathname, item);
                    return (
                      <li key={item.href} role="none">
                        <Link
                          href={item.href}
                          role="menuitem"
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
              <div className="border-t border-border p-2">
                <form action={signOutAction}>
                  <button
                    type="submit"
                    role="menuitem"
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

        {/* Desktop */}
        <DesktopTabs />
      </div>
    </header>
  );
}
