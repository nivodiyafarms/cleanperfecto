import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import HeroOfferBadge, { formatHeroOfferEndsLabel } from "./HeroOfferBadge";

const ORIGINAL_TZ = process.env.TZ;
const ZONES = ["UTC", "America/Chicago", "America/Los_Angeles", "Asia/Kolkata"];

afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

function render(nowIso: string) {
  return renderToStaticMarkup(createElement(HeroOfferBadge, { nowIso }));
}

describe("HeroOfferBadge", () => {
  it("shows the offer, Central end date, and countdown before expiration", () => {
    const html = render("2026-12-27T15:49:00.000Z");
    expect(html).toContain("hero-offer-badge");
    expect(html).toContain("Limited-time offer");
    expect(html).toContain("Ends Dec 31, 11:59 PM CT");
    // Offer ends Jan 1, 2027 00:00 CT = 06:00 UTC. 4 days, 14 h, 11 min left.
    expect(html).toContain("4d 14h 11m 00s remaining");
  });

  it("shows the final second just before expiration", () => {
    const html = render("2027-01-01T05:59:59.000Z");
    expect(html).toContain("0d 00h 00m 01s remaining");
  });

  it("switches to the 15% New Year offer at and after the December expiration, with no end date or countdown", () => {
    for (const nowIso of ["2027-01-01T06:00:00.000Z", "2027-01-02T12:00:00.000Z"]) {
      const html = render(nowIso);
      expect(html).toContain("up to 15%");
      expect(html).toContain("Limited-time offer");
      expect(html).not.toContain("Ends ");
      expect(html).not.toContain("remaining");
      expect(html).not.toContain("hero-offer-countdown");
    }
  });

  it("renders identical markup in every browser time zone", () => {
    for (const nowIso of ["2026-12-27T15:49:00.000Z", "2027-01-01T05:59:59.000Z", "2027-01-01T06:00:00.000Z"]) {
      const outputs = ZONES.map((zone) => {
        process.env.TZ = zone;
        return render(nowIso);
      });
      expect(new Set(outputs).size).toBe(1);
    }
    process.env.TZ = "Asia/Kolkata";
    expect(formatHeroOfferEndsLabel("2027-01-01T06:00:00.000Z")).toBe("Ends Dec 31, 11:59 PM CT");
  });
});
