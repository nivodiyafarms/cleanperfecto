import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import RewardsOngoingOffer from "@/components/offers/RewardsOngoingOffer";
import {
  formatOfferEndsLabel,
  getActiveOfferContent,
  offerPopupStorageKey,
} from "./offer-popup";
import { OFFER_ENDS_AT } from "./first-cleaning-offer";

describe("offer popup content", () => {
  it("describes the active December 20% offer with its end time and qualification", () => {
    const content = getActiveOfferContent(new Date("2026-12-26T23:00:00.000Z"));
    expect(content).not.toBeNull();
    expect(content!.headline).toBe("A Christmas gift from us: save up to 20% on your first cleaning.");
    expect(content!.endsLabel).toBe("Ends Dec 31, 2026, 11:59 PM CT");
    expect(content!.qualification).toContain("New customers");
    expect(content!.qualification).toContain("$99 minimum service total");
    expect(content!.qualification).toContain("excludes add-ons");
  });

  it("shows December one minute before Jan 1, 2027 00:00 CT and the New Year offer at that instant", () => {
    const before = getActiveOfferContent(new Date(OFFER_ENDS_AT.getTime() - 60_000));
    expect(before!.headline).toBe("A Christmas gift from us: save up to 20% on your first cleaning.");
    expect(getActiveOfferContent(OFFER_ENDS_AT)!.headline).toBe(
      "New Year offer: save up to 15% on your first cleaning."
    );
    expect(getActiveOfferContent(new Date("2027-01-15T12:00:00.000Z"))!.offerVersion).toBe(
      "first-cleaning-newyear-2027-01"
    );
  });

  it("uses a different session key for each offer version so a new offer can show again", () => {
    expect(offerPopupStorageKey("first-cleaning-december-2026-12")).not.toBe(
      offerPopupStorageKey("first-cleaning-future")
    );
  });

  it("formats the standard offer end as Nov 30, 2026, 11:59 PM CT", () => {
    const standard = getActiveOfferContent(new Date("2026-10-15T12:00:00.000Z"));
    expect(standard!.headline).toBe("Save up to 25% on your first cleaning.");
    expect(standard!.endsLabel).toBe("Ends Nov 30, 2026, 11:59 PM CT");
    expect(formatOfferEndsLabel(OFFER_ENDS_AT.toISOString())).toBe("Ends Dec 31, 2026, 11:59 PM CT");
  });
});

describe("RewardsOngoingOffer", () => {
  it("shows the ongoing offer while it is active", () => {
    const html = renderToStaticMarkup(
      createElement(RewardsOngoingOffer, { nowIso: "2026-12-26T23:00:00.000Z" })
    );
    expect(html).toContain("Ongoing offer");
    expect(html).toContain("save up to 20% on your first cleaning");
    expect(html).toContain("Ends Dec 31, 2026, 11:59 PM CT");
    expect(html).toContain('href="/terms#first-cleaning-offer"');
    expect(html).toContain('href="/quote"');
  });

  it("shows the New Year 15% offer with no end date from Jan 1, 2027", () => {
    const html = renderToStaticMarkup(
      createElement(RewardsOngoingOffer, { nowIso: "2027-01-01T06:00:00.000Z" })
    );
    expect(html).toContain("New Year offer: save up to 15% on your first cleaning.");
    expect(html).toContain("Limited-time offer");
    expect(html).not.toContain("Ends ");
  });
});

describe("offer popup placement", () => {
  it("is on public landing pages and not on quote, booking, portal, or admin pages", () => {
    for (const page of [
      "src/app/page.tsx",
      "src/app/locations/page.tsx",
      "src/app/locations/[slug]/page.tsx",
      "src/app/add-ons/page.tsx",
      "src/app/rewards/page.tsx",
    ]) {
      expect(readFileSync(page, "utf8")).toContain("<OfferPopup");
    }
    expect(readFileSync("src/app/locations/[slug]/page.tsx", "utf8")).toContain(
      "<OfferPopup quoteHref={quoteHref} />"
    );
    for (const page of [
      "src/app/quote/page.tsx",
      "src/app/layout.tsx",
    ]) {
      expect(readFileSync(page, "utf8")).not.toContain("OfferPopup");
    }
  });

  it("checks the active offer in the browser and remembers it for the session", () => {
    const popup = readFileSync("src/components/offers/OfferPopup.tsx", "utf8");
    expect(popup).toContain("getActiveOfferContent(new Date())");
    expect(popup).toContain("sessionStorage");
    expect(popup).toContain('role="dialog"');
    expect(popup).toContain('aria-modal="true"');
    expect(popup).toContain('"Escape"');
  });

  it("keeps the top banner pointed at the quote page", () => {
    const nav = readFileSync("src/components/nav/SiteNav.tsx", "utf8");
    expect(nav).not.toContain("REWARDS_PAGE_HREF");
    const banner = nav.slice(nav.indexOf("showOfferAnnouncement &&"));
    expect(banner.slice(0, banner.indexOf("</Link>"))).toContain("href={quoteHref}");
  });
});

describe("HeroOfferBadge", () => {
  it("shows the turquoise up-to offer label linking to /quote while an offer is active", async () => {
    const { default: HeroOfferBadge } = await import("@/components/hero/HeroOfferBadge");
    const html = renderToStaticMarkup(
      createElement(HeroOfferBadge, { nowIso: "2026-12-26T23:00:00.000Z" })
    );
    expect(html).toContain("New customers save ");
    expect(html).toContain("up to 20%");
    expect(html).toContain("on their first cleaning");
    expect(html).toContain('href="/quote"');
    expect(readFileSync("src/components/hero/Hero.tsx", "utf8")).toContain("<HeroOfferBadge nowIso=");
    expect(html).toContain("Limited-time offer");
    expect(html).toContain("Ends Dec 31, 11:59 PM CT");
    expect(html).toMatch(/\d+d \d{2}h \d{2}m \d{2}s remaining/);
  });

  it("shows the 15% New Year offer after the December offer ends", async () => {
    const { default: HeroOfferBadge } = await import("@/components/hero/HeroOfferBadge");
    const html = renderToStaticMarkup(
      createElement(HeroOfferBadge, { nowIso: "2027-01-01T06:00:00.000Z" })
    );
    expect(html).toContain("up to 15%");
  });
});

  it("switches from the December label to the New Year label at the exact December end", async () => {
    const { default: HeroOfferBadge } = await import("@/components/hero/HeroOfferBadge");
    const { OFFER_ENDS_AT } = await import("@/lib/offers/first-cleaning-offer");
    const before = renderToStaticMarkup(
      createElement(HeroOfferBadge, { nowIso: new Date(OFFER_ENDS_AT.getTime() - 1000).toISOString() })
    );
    expect(before).toContain("hero-offer-timer");
    expect(before).toContain("up to 20%");
    const at = renderToStaticMarkup(
      createElement(HeroOfferBadge, { nowIso: OFFER_ENDS_AT.toISOString() })
    );
    expect(at).toContain("up to 15%");
    expect(at).not.toContain("Ends ");
  });

  it("formats the end label from the configured deadline", async () => {
    const { formatHeroOfferEndsLabel } = await import("@/components/hero/HeroOfferBadge");
    const { OFFER_ENDS_AT, OFFER_SWITCH_AT } = await import("@/lib/offers/first-cleaning-offer");
    expect(formatHeroOfferEndsLabel(OFFER_ENDS_AT.toISOString())).toBe("Ends Dec 31, 11:59 PM CT");
    expect(formatHeroOfferEndsLabel(OFFER_SWITCH_AT.toISOString())).toBe("Ends Nov 30, 11:59 PM CT");
  });
