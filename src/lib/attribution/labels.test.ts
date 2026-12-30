import { describe, expect, it } from "vitest";
import { formatMarketingChannelBadge, formatMarketingChannelLabel, isAttributionRecord } from "./labels";

describe("attribution labels", () => {
  it("formats channel labels for admin display", () => {
    expect(formatMarketingChannelLabel("google_business_profile")).toBe("Google Business Profile");
    expect(formatMarketingChannelLabel(null)).toBe("Not tracked");
    expect(formatMarketingChannelBadge(null)).toBe("Not tracked");
  });

  it("validates attribution records", () => {
    expect(
      isAttributionRecord({
        version: 1,
        channel: "google_organic",
        firstVisitAt: "2026-12-29T16:35:00.000Z",
      })
    ).toBe(true);
    expect(isAttributionRecord({ version: 1, channel: "nope", firstVisitAt: "x" })).toBe(false);
    expect(isAttributionRecord(null)).toBe(false);
  });
});
