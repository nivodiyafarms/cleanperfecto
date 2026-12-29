import { describe, expect, it } from "vitest";
import { classifyMarketingChannel } from "./classify-channel";
import type { FirstTouchSignals } from "./types";

function signals(overrides: Partial<FirstTouchSignals> = {}): FirstTouchSignals {
  return {
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    utmTerm: null,
    utmContent: null,
    gclid: null,
    referringDomain: null,
    landingPath: "/",
    firstVisitAt: "2026-12-29T16:35:00.000Z",
    ...overrides,
  };
}

describe("classifyMarketingChannel", () => {
  it("classifies a valid gclid as Google Ads (highest priority)", () => {
    expect(
      classifyMarketingChannel(
        signals({
          gclid: "Cj0KCQ",
          utmSource: "google",
          utmMedium: "organic",
          utmCampaign: "gbp",
        })
      )
    ).toBe("google_ads");
  });

  it("classifies paid UTM medium as Paid advertising", () => {
    expect(classifyMarketingChannel(signals({ utmSource: "google", utmMedium: "cpc" }))).toBe("paid");
    expect(classifyMarketingChannel(signals({ utmMedium: "ppc" }))).toBe("paid");
  });

  it("classifies the approved GBP URL tags as Google Business Profile", () => {
    expect(
      classifyMarketingChannel(
        signals({ utmSource: "google", utmMedium: "organic", utmCampaign: "gbp", landingPath: "/" })
      )
    ).toBe("google_business_profile");
  });

  it("classifies google+organic without gbp as Google Organic", () => {
    expect(classifyMarketingChannel(signals({ utmSource: "google", utmMedium: "organic" }))).toBe(
      "google_organic"
    );
  });

  it("classifies a Google search referrer as Google Organic", () => {
    expect(classifyMarketingChannel(signals({ referringDomain: "www.google.com" }))).toBe("google_organic");
  });

  it("classifies Facebook / Instagram as Social Media", () => {
    expect(classifyMarketingChannel(signals({ utmSource: "facebook", utmMedium: "social" }))).toBe("social");
    expect(classifyMarketingChannel(signals({ referringDomain: "l.instagram.com" }))).toBe("social");
  });

  it("classifies flyer / QR tags as Offline Marketing", () => {
    expect(classifyMarketingChannel(signals({ utmSource: "flyer", utmMedium: "offline" }))).toBe("offline");
    expect(classifyMarketingChannel(signals({ utmMedium: "qr" }))).toBe("offline");
  });

  it("classifies other external domains as Referral Website", () => {
    expect(classifyMarketingChannel(signals({ referringDomain: "nextdoor-neighbor.example" }))).toBe(
      "referral_website"
    );
  });

  it("classifies empty signals as Direct / Unknown", () => {
    expect(classifyMarketingChannel(signals())).toBe("direct_unknown");
  });
});
