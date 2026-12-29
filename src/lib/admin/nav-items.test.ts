import { describe, expect, it } from "vitest";
import {
  ADMIN_NAV_GROUPS,
  filterAdminNavGroups,
  flattenAdminNavItems,
  getAdminPageTitle,
} from "./nav-items";

describe("admin nav items", () => {
  it("keeps the existing destination labels and routes", () => {
    const items = flattenAdminNavItems();
    expect(items.map((item) => [item.label, item.href])).toEqual([
      ["Schedule", "/admin"],
      ["Requests", "/admin/requests"],
      ["Quotes", "/admin/quotes"],
      ["Agreed Quotes", "/admin/agreed-quotes"],
      ["Packages", "/admin/packages"],
      ["Cleaners", "/admin/cleaners"],
      ["Availability", "/admin/availability"],
      ["Google Reviews", "/admin/google-reviews"],
      ["Referrals", "/admin/referrals"],
    ]);
  });

  it("groups destinations as Daily work / Sales / Team / Growth", () => {
    expect(ADMIN_NAV_GROUPS.map((group) => group.label)).toEqual(["Daily work", "Sales", "Team", "Growth"]);
  });

  it("shows all links for owner and operations when no capability gates are set", () => {
    const owner = flattenAdminNavItems(filterAdminNavGroups("owner_admin"));
    const operations = flattenAdminNavItems(filterAdminNavGroups("operations"));
    expect(owner).toHaveLength(9);
    expect(operations).toHaveLength(9);
  });

  it("titles nested detail pages from their parent section", () => {
    expect(getAdminPageTitle("/admin", "admin")).toBe("Schedule");
    expect(getAdminPageTitle("/admin/visits/abc", "admin")).toBe("Schedule");
    expect(getAdminPageTitle("/admin/requests/visit-1", "admin")).toBe("Requests");
    expect(getAdminPageTitle("/admin/quotes/q1", "admin")).toBe("Quotes");
    expect(getAdminPageTitle("/admin/agreed-quotes/inv-1", "admin")).toBe("Agreed Quotes");
    expect(getAdminPageTitle("/admin/packages/pkg-1", "admin")).toBe("Packages");
    expect(getAdminPageTitle("/admin/cleaners/c1", "admin")).toBe("Cleaners");
  });

  it("filters capability-gated items when present", () => {
    const gated = filterAdminNavGroups("operations", [
      {
        id: "growth",
        label: "Growth",
        items: [
          { href: "/admin/google-reviews", label: "Google Reviews", icon: "google-reviews" },
          {
            href: "/admin/referrals",
            label: "Referrals",
            icon: "referrals",
            capability: "manage_referral_program",
          },
        ],
      },
    ]);
    expect(gated[0]?.items.map((item) => item.label)).toEqual(["Google Reviews"]);
  });
});
