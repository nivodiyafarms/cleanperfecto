import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import FirstCleaningOfferBadge from "./FirstCleaningOfferBadge";

describe("FirstCleaningOfferBadge", () => {
  describe('variant="homepage"', () => {
    it("renders the simplified December offer, countdown, and referral link before expiry", () => {
      const html = renderToStaticMarkup(
        createElement(FirstCleaningOfferBadge, {
          nowIso: "2026-12-15T18:00:00.000Z",
          variant: "homepage",
        })
      );

      expect(html).toContain("Get 20% off your first cleaning");
      expect(html).toContain("Ends Dec 31, 11:59 PM CT ·");
      expect(html).toContain("Refer a friend. You both get $15 off.");
      expect(html).toContain('href="/rewards"');
      expect(html).toContain("Learn more");

      expect(html).not.toContain("Book during December 2026");
      expect(html).not.toContain("$99 minimum");
      expect(html).not.toContain("See terms");
    });

    it("shows the New Year offer without a December countdown at Jan 1 2027 00:00 CT and keeps the referral message", () => {
      const html = renderToStaticMarkup(
        createElement(FirstCleaningOfferBadge, {
          nowIso: "2027-01-01T06:00:00.000Z",
          variant: "homepage",
        })
      );

      expect(html).not.toContain("Get 20% off your first cleaning");
      expect(html).not.toContain("Ends Dec 31");
      expect(html).toContain("New Year offer: save up to 15% on your first cleaning.");
      expect(html).not.toContain("remaining");
      expect(html).toContain("Refer a friend. You both get $15 off.");
      expect(html).toContain('href="/rewards"');
      expect(html).toContain("Learn more");
    });
  });

  describe('variant="default" (/quote)', () => {
    it("preserves the existing December presentation before expiry", () => {
      const html = renderToStaticMarkup(
        createElement(FirstCleaningOfferBadge, {
          nowIso: "2026-12-15T18:00:00.000Z",
        })
      );

      expect(html).toContain("A Christmas gift from us: save up to 20% on your first cleaning.");
      expect(html).toContain("Book during December 2026");
      expect(html).toContain("Start checkout by Dec 31, 11:59 PM CT ·");
      expect(html).toContain("$99 minimum service total");
    });

    it("links the December 'See terms' text to the first-cleaning-offer section of /terms in a new tab", () => {
      const html = renderToStaticMarkup(
        createElement(FirstCleaningOfferBadge, {
          nowIso: "2026-12-15T18:00:00.000Z",
        })
      );

      const link = html.match(/<a [^>]*>See terms<\/a>/);
      expect(link, "See terms should be a link").not.toBeNull();
      expect(link![0]).toContain('href="/terms#first-cleaning-offer"');
      expect(link![0]).toContain('target="_blank"');
      expect(link![0]).toContain('rel="noopener noreferrer"');
      expect(html).toContain("excludes add-ons. ");
    });

    it("shows the New Year 15% offer with no December wording at and after Jan 1 2027 00:00 CT", () => {
      for (const nowIso of ["2027-01-01T06:00:00.000Z", "2027-02-10T18:00:00.000Z"]) {
        const html = renderToStaticMarkup(createElement(FirstCleaningOfferBadge, { nowIso }));
        expect(html).toContain("New Year offer: save up to 15% on your first cleaning.");
        expect(html).not.toContain("Christmas");
        expect(html).not.toContain("December");
        expect(html).not.toContain("Dec 31");
        expect(html).not.toContain("remaining");
        expect(html).toContain("$99 minimum service total");
      }
    });
  });
});
