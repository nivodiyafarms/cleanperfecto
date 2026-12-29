import { describe, expect, it } from "vitest";
import { findActiveNavItem, isNavItemActive } from "./active-path";

describe("isNavItemActive", () => {
  it("matches exact paths", () => {
    expect(isNavItemActive("/my/profile", { href: "/my/profile", match: "exact" })).toBe(true);
    expect(isNavItemActive("/my/profile/extra", { href: "/my/profile", match: "exact" })).toBe(false);
  });

  it("matches nested detail pages with prefix", () => {
    expect(isNavItemActive("/admin/requests", { href: "/admin/requests" })).toBe(true);
    expect(isNavItemActive("/admin/requests/visit-1", { href: "/admin/requests" })).toBe(true);
    expect(isNavItemActive("/admin/requestss", { href: "/admin/requests" })).toBe(false);
    expect(isNavItemActive("/admin/quotes", { href: "/admin/requests" })).toBe(false);
  });

  it("matches admin schedule without claiming every /admin/* route", () => {
    const rule = { href: "/admin", match: "admin-schedule" as const };
    expect(isNavItemActive("/admin", rule)).toBe(true);
    expect(isNavItemActive("/admin/visits/abc", rule)).toBe(true);
    expect(isNavItemActive("/admin/visits", rule)).toBe(true);
    expect(isNavItemActive("/admin/requests", rule)).toBe(false);
    expect(isNavItemActive("/admin/quotes", rule)).toBe(false);
  });

  it("matches customer home only at /my", () => {
    const rule = { href: "/my", match: "customer-home" as const };
    expect(isNavItemActive("/my", rule)).toBe(true);
    expect(isNavItemActive("/my/cleanings", rule)).toBe(false);
    expect(isNavItemActive("/my/profile", rule)).toBe(false);
  });
});

describe("findActiveNavItem", () => {
  it("returns the first matching item", () => {
    const items = [
      { href: "/admin", match: "admin-schedule" as const, label: "Schedule" },
      { href: "/admin/requests", label: "Requests" },
    ];
    expect(findActiveNavItem("/admin/requests/v1", items)?.label).toBe("Requests");
    expect(findActiveNavItem("/admin/visits/v1", items)?.label).toBe("Schedule");
  });
});
