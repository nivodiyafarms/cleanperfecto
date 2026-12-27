import { describe, expect, it } from "vitest";
import { PRIMARY_NAV_LINKS, SITE_LOGO_HREF } from "@/lib/site-nav";

describe("PRIMARY_NAV_LINKS homepage section hashes", () => {
  it("uses root-relative /# hrefs and links Locations to /locations", () => {
    expect(PRIMARY_NAV_LINKS).toEqual([
      { href: "/#services", label: "Services" },
      { href: "/#how-it-works", label: "How it works" },
      { href: "/#specializations", label: "Specializations" },
      { href: "/locations", label: "Locations" },
      { href: "/add-ons", label: "Add-ons" },
      { href: "/rewards", label: "Offers & Rewards" },
    ]);
  });

  it("keeps Locations, Add-ons, and Offers & Rewards routes intact", () => {
    expect(PRIMARY_NAV_LINKS.find((l) => l.label === "Locations")?.href).toBe("/locations");
    expect(PRIMARY_NAV_LINKS.find((l) => l.label === "Add-ons")?.href).toBe("/add-ons");
    expect(PRIMARY_NAV_LINKS.find((l) => l.label === "Offers & Rewards")?.href).toBe("/rewards");
  });
});

describe("SITE_LOGO_HREF", () => {
  it("points at the homepage hero with a root-relative hash", () => {
    expect(SITE_LOGO_HREF).toBe("/#hero");
  });
});
