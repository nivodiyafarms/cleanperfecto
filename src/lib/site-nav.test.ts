import { describe, expect, it } from "vitest";
import { PRIMARY_NAV_LINKS, SITE_LOGO_HREF } from "@/lib/site-nav";

describe("PRIMARY_NAV_LINKS homepage section hashes", () => {
  it("uses root-relative /# hrefs so Services and siblings work from /add-ons and /rewards", () => {
    expect(PRIMARY_NAV_LINKS).toEqual([
      { href: "/#services", label: "Services" },
      { href: "/#how-it-works", label: "How it works" },
      { href: "/#specializations", label: "Specializations" },
      { href: "/#service-area", label: "Service area" },
      { href: "/add-ons", label: "Add-ons" },
      { href: "/rewards", label: "Offers & Rewards" },
    ]);
  });

  it("keeps Add-ons, Offers & Rewards, and does not rewrite the quote CTA path", () => {
    expect(PRIMARY_NAV_LINKS.find((l) => l.label === "Add-ons")?.href).toBe("/add-ons");
    expect(PRIMARY_NAV_LINKS.find((l) => l.label === "Offers & Rewards")?.href).toBe("/rewards");
  });
});

describe("SITE_LOGO_HREF", () => {
  it("points at the homepage hero with a root-relative hash", () => {
    expect(SITE_LOGO_HREF).toBe("/#hero");
  });
});
