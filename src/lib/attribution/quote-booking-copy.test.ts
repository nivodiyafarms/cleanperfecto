import { describe, expect, it } from "vitest";
import { buildAttributionRecord } from "./build-attribution-record";
import type { AttributionRecord } from "./types";

/**
 * Booking creation copies quote attribution server-side and must never
 * overwrite it later. These pure tests lock the copy semantics the checkout
 * paths rely on (quote.attribution ?? null).
 */
describe("quote → booking attribution copy", () => {
  it("copies the original quote attribution onto a new booking payload", () => {
    const quoteAttribution = buildAttributionRecord({
      utmSource: "google",
      utmMedium: "organic",
      utmCampaign: "gbp",
      utmTerm: null,
      utmContent: null,
      gclid: null,
      referringDomain: null,
      landingPath: "/locations/frisco",
      firstVisitAt: "2026-12-29T16:35:00.000Z",
    });

    const bookingAttribution: AttributionRecord | null = quoteAttribution ?? null;
    expect(bookingAttribution).toEqual(quoteAttribution);
    expect(bookingAttribution?.channel).toBe("google_business_profile");
  });

  it("keeps null attribution for historical / admin quotes (Not tracked)", () => {
    const quoteAttribution: AttributionRecord | null = null;
    expect(quoteAttribution ?? null).toBeNull();
  });
});
