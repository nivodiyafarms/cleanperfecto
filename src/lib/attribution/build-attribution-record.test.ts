import { describe, expect, it } from "vitest";
import { buildAttributionRecord } from "./build-attribution-record";
import type { FirstTouchSignals } from "./types";

describe("buildAttributionRecord", () => {
  it("attaches the classified channel for a GBP-tagged visit", () => {
    const signals: FirstTouchSignals = {
      utmSource: "google",
      utmMedium: "organic",
      utmCampaign: "gbp",
      utmTerm: null,
      utmContent: "appointment",
      gclid: null,
      referringDomain: null,
      landingPath: "/quote",
      firstVisitAt: "2026-12-29T16:35:00.000Z",
    };
    expect(buildAttributionRecord(signals)).toMatchObject({
      version: 1,
      channel: "google_business_profile",
      utmCampaign: "gbp",
      landingPath: "/quote",
    });
  });

  it("keeps referral-code-independent attribution for a direct visit", () => {
    const record = buildAttributionRecord({
      utmSource: null,
      utmMedium: null,
      utmCampaign: null,
      utmTerm: null,
      utmContent: null,
      gclid: null,
      referringDomain: null,
      landingPath: "/",
      firstVisitAt: "2026-12-29T16:35:00.000Z",
    });
    expect(record.channel).toBe("direct_unknown");
  });
});
