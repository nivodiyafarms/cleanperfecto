import { describe, expect, it } from "vitest";
import {
  buildFirstTouchSignals,
  sanitizeCampaignToken,
  sanitizeGclid,
  sanitizeLandingPath,
  sanitizeReferringDomain,
} from "./sanitize";

describe("sanitizeCampaignToken", () => {
  it("accepts safe UTM tokens and lowercases them", () => {
    expect(sanitizeCampaignToken("Google")).toBe("google");
    expect(sanitizeCampaignToken("deep_cleaning")).toBe("deep_cleaning");
  });

  it("rejects email-like and phone-like values", () => {
    expect(sanitizeCampaignToken("user@example.com")).toBeNull();
    expect(sanitizeCampaignToken("+14695550100")).toBeNull();
    expect(sanitizeCampaignToken("email=jane")).toBeNull();
  });

  it("rejects unsafe characters and empty values", () => {
    expect(sanitizeCampaignToken("hello world")).toBeNull();
    expect(sanitizeCampaignToken("")).toBeNull();
    expect(sanitizeCampaignToken("a".repeat(121))).toBeNull();
  });
});

describe("sanitizeGclid", () => {
  it("accepts a typical gclid and rejects PII-like values", () => {
    expect(sanitizeGclid("Cj0KCQj")).toBe("Cj0KCQj");
    expect(sanitizeGclid("user@x.com")).toBeNull();
  });
});

describe("sanitizeReferringDomain", () => {
  it("keeps hostname only and drops own / localhost domains", () => {
    expect(sanitizeReferringDomain("https://www.google.com/search?q=clean")).toBe("www.google.com");
    expect(sanitizeReferringDomain("https://www.cleanperfecto.com/quote")).toBeNull();
    expect(sanitizeReferringDomain("http://localhost:3000/")).toBeNull();
  });

  it("never keeps a full URL path", () => {
    expect(sanitizeReferringDomain("https://facebook.com/some/path")).toBe("facebook.com");
  });
});

describe("sanitizeLandingPath", () => {
  it("keeps a clean path and strips query/hash", () => {
    expect(sanitizeLandingPath("/locations/frisco")).toBe("/locations/frisco");
    expect(sanitizeLandingPath("/quote?ref=abc#x")).toBe("/quote");
  });

  it("rejects path traversal", () => {
    expect(sanitizeLandingPath("/../etc/passwd")).toBeNull();
  });
});

describe("buildFirstTouchSignals", () => {
  it("captures GBP tags, landing path, and referrer domain from browser input", () => {
    const result = buildFirstTouchSignals(
      {
        pathname: "/locations/frisco",
        search: "?utm_source=google&utm_medium=organic&utm_campaign=gbp&utm_content=website_button",
        referrer: "https://www.google.com/",
      },
      new Date("2026-12-29T16:35:00.000Z")
    );
    expect(result).toMatchObject({
      utmSource: "google",
      utmMedium: "organic",
      utmCampaign: "gbp",
      utmContent: "website_button",
      referringDomain: "www.google.com",
      landingPath: "/locations/frisco",
      firstVisitAt: "2026-12-29T16:35:00.000Z",
    });
  });

  it("drops malformed / personal-looking parameters without throwing", () => {
    const result = buildFirstTouchSignals({
      pathname: "/",
      search: "?utm_source=user@evil.com&gclid=ok-gclid&utm_medium=cpc",
      referrer: "",
    });
    expect(result.utmSource).toBeNull();
    expect(result.gclid).toBe("ok-gclid");
    expect(result.utmMedium).toBe("cpc");
  });
});
