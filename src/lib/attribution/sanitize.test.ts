import { describe, expect, it } from "vitest";
import {
  buildFirstTouchSignals,
  decodeOnce,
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

  it("rejects email-like, phone-like, and encoded personal values", () => {
    expect(sanitizeCampaignToken("user@example.com")).toBeNull();
    expect(sanitizeCampaignToken("+14695550100")).toBeNull();
    expect(sanitizeCampaignToken("email=jane")).toBeNull();
    expect(sanitizeCampaignToken("user%40example.com")).toBeNull();
  });

  it("rejects unsafe characters, query fragments, and empty values", () => {
    expect(sanitizeCampaignToken("hello world")).toBeNull();
    expect(sanitizeCampaignToken("")).toBeNull();
    expect(sanitizeCampaignToken("a".repeat(121))).toBeNull();
    expect(sanitizeCampaignToken("foo&bar")).toBeNull();
  });
});

describe("sanitizeGclid", () => {
  it("accepts a realistic gclid that contains consecutive digits", () => {
    // Real gclid values routinely include long digit runs; those must not be
    // treated as phone-like PII.
    const gclid = "Cj0KCQjw1Y3DBhCoARIsAExbjeh1234567890AbCdEf";
    expect(sanitizeGclid(gclid)).toBe(gclid);
  });

  it("rejects email-like values while still allowing digit runs", () => {
    expect(sanitizeGclid("user@x.com")).toBeNull();
    expect(sanitizeGclid("user%40x.com")).toBeNull();
    expect(sanitizeGclid("EAIaI0obChMI1234567890")).toBe("EAIaI0obChMI1234567890");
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
  it("keeps allowlisted paths and strips query/hash", () => {
    expect(sanitizeLandingPath("/locations/frisco")).toBe("/locations/frisco");
    expect(sanitizeLandingPath("/quote?ref=abc#x")).toBe("/quote");
  });

  it("rejects path traversal, private routes, and unknown paths", () => {
    expect(sanitizeLandingPath("/../etc/passwd")).toBeNull();
    expect(sanitizeLandingPath("/admin/quotes")).toBeNull();
    expect(sanitizeLandingPath("/locations/mckinney")).toBeNull();
    expect(sanitizeLandingPath("/not-a-real-page")).toBeNull();
  });

  it("rejects encoded personal information in the path", () => {
    expect(sanitizeLandingPath("/quote/%6aane%40example.com")).toBeNull();
    expect(decodeOnce("%40")).toBe("@");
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

  it("drops malformed / personal-looking parameters and never stores the raw query string", () => {
    const result = buildFirstTouchSignals({
      pathname: "/",
      search: "?utm_source=user@evil.com&gclid=Cj0KCQjw1234567890Ab&utm_medium=cpc",
      referrer: "",
    });
    expect(result.utmSource).toBeNull();
    expect(result.gclid).toBe("Cj0KCQjw1234567890Ab");
    expect(result.utmMedium).toBe("cpc");
    expect(JSON.stringify(result)).not.toContain("utm_source=user");
  });

  it("falls back to / when the landing path is not allowlisted", () => {
    const result = buildFirstTouchSignals({
      pathname: "/secret-internal",
      search: "?utm_source=google&utm_medium=organic&utm_campaign=gbp",
      referrer: "",
    });
    expect(result.landingPath).toBe("/");
    expect(result.utmCampaign).toBe("gbp");
  });
});
