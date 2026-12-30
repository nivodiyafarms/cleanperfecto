import { describe, expect, it } from "vitest";
import {
  ATTRIBUTION_COOKIE_MAX_AGE_SECONDS,
  attributionCookieOptions,
  parseAttributionCookie,
  serializeAttributionCookie,
} from "./cookie";
import type { FirstTouchSignals } from "./types";

const SECRET = "a".repeat(32);

function signals(overrides: Partial<FirstTouchSignals> = {}): FirstTouchSignals {
  return {
    utmSource: "google",
    utmMedium: "organic",
    utmCampaign: "gbp",
    utmTerm: null,
    utmContent: "website_button",
    gclid: null,
    referringDomain: null,
    landingPath: "/locations/frisco",
    firstVisitAt: "2026-12-29T16:35:00.000Z",
    ...overrides,
  };
}

describe("attribution cookie", () => {
  it("round-trips a signed first-touch payload", () => {
    const raw = serializeAttributionCookie(signals(), SECRET);
    const parsed = parseAttributionCookie(raw, SECRET, new Date("2026-12-30T00:00:00.000Z"));
    expect(parsed).toMatchObject({
      utmSource: "google",
      utmMedium: "organic",
      utmCampaign: "gbp",
      landingPath: "/locations/frisco",
    });
  });

  it("rejects a tampered payload", () => {
    const raw = serializeAttributionCookie(signals(), SECRET);
    const [payload] = raw.split(".");
    expect(parseAttributionCookie(`${payload}.deadbeef`, SECRET)).toBeNull();
  });

  it("rejects an expired first-touch cookie after 30 days", () => {
    const raw = serializeAttributionCookie(signals({ firstVisitAt: "2026-11-01T00:00:00.000Z" }), SECRET);
    const afterExpiry = new Date(
      new Date("2026-11-01T00:00:00.000Z").getTime() + (ATTRIBUTION_COOKIE_MAX_AGE_SECONDS + 60) * 1000
    );
    expect(parseAttributionCookie(raw, SECRET, afterExpiry)).toBeNull();
  });

  it("keeps a returning visitor first touch within 30 days", () => {
    const raw = serializeAttributionCookie(signals({ firstVisitAt: "2026-12-01T00:00:00.000Z" }), SECRET);
    expect(parseAttributionCookie(raw, SECRET, new Date("2026-12-20T00:00:00.000Z"))?.utmCampaign).toBe(
      "gbp"
    );
  });

  it("sets Secure + HttpOnly + SameSite=Lax in production", () => {
    expect(attributionCookieOptions(true)).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: ATTRIBUTION_COOKIE_MAX_AGE_SECONDS,
    });
    expect(attributionCookieOptions(false).secure).toBe(false);
  });
});
