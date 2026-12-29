import { describe, expect, it } from "vitest";
import { formatLeadSourceDisplay } from "./lead-source-label";

describe("formatLeadSourceDisplay", () => {
  it("returns Not provided for null or empty lead source", () => {
    expect(formatLeadSourceDisplay(null)).toBe("Not provided");
    expect(formatLeadSourceDisplay(undefined)).toBe("Not provided");
    expect(formatLeadSourceDisplay("")).toBe("Not provided");
    expect(formatLeadSourceDisplay("   ")).toBe("Not provided");
  });

  it("maps known lead_source ids to friendly labels", () => {
    expect(formatLeadSourceDisplay("google")).toBe("Google");
    expect(formatLeadSourceDisplay("facebook_instagram")).toBe("Facebook / Instagram");
    expect(formatLeadSourceDisplay("referral")).toBe("Friend / Referral");
    expect(formatLeadSourceDisplay("other")).toBe("Other");
  });

  it("appends lead_source_detail when present", () => {
    expect(formatLeadSourceDisplay("other", "Nextdoor post")).toBe("Other — Nextdoor post");
    expect(formatLeadSourceDisplay("google", "  search ad  ")).toBe("Google — search ad");
  });

  it("falls back to the raw id when unrecognized", () => {
    expect(formatLeadSourceDisplay("tiktok")).toBe("tiktok");
  });
});
