import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { formatGoogleReviewDate } from "./format-review-date";
import GoogleReviewsCarousel from "@/components/sections/GoogleReviewsCarousel";
import type { PublicFeaturedReview } from "./types";

const ORIGINAL_TZ = process.env.TZ;
const ZONES = ["UTC", "America/Chicago", "America/Los_Angeles", "Asia/Kolkata"];

afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

describe("formatGoogleReviewDate", () => {
  it("uses the Central Time calendar day for timestamps just after midnight UTC", () => {
    // 03:30 UTC on Oct 15 is 10:30 PM CDT on Oct 14.
    expect(formatGoogleReviewDate("2026-10-15T03:30:00.000Z")).toBe("Oct 14, 2026");
    // PostgREST style offset.
    expect(formatGoogleReviewDate("2026-10-15T03:30:00+00:00")).toBe("Oct 14, 2026");
    // Winter (CST, UTC-6): 05:30 UTC on Jan 2 is 11:30 PM CST on Jan 1.
    expect(formatGoogleReviewDate("2027-01-02T05:30:00Z")).toBe("Jan 1, 2027");
    // Same instant written with a non-UTC offset.
    expect(formatGoogleReviewDate("2026-10-15T09:00:00+05:30")).toBe("Oct 14, 2026");
  });

  it("handles daylight-saving transitions", () => {
    // DST starts Mar 8, 2026 at 2:00 AM CST (08:00 UTC).
    expect(formatGoogleReviewDate("2026-03-08T07:59:00Z")).toBe("Mar 8, 2026");
    expect(formatGoogleReviewDate("2026-03-08T08:01:00Z")).toBe("Mar 8, 2026");
    // Just before midnight Central on the day before DST starts.
    expect(formatGoogleReviewDate("2026-03-08T05:59:00Z")).toBe("Mar 7, 2026");
    // DST ends Nov 1, 2026 at 2:00 AM CDT (07:00 UTC).
    expect(formatGoogleReviewDate("2026-11-01T06:30:00Z")).toBe("Nov 1, 2026");
    expect(formatGoogleReviewDate("2026-11-01T05:30:00Z")).toBe("Nov 1, 2026");
    expect(formatGoogleReviewDate("2026-11-01T04:59:00Z")).toBe("Oct 31, 2026");
  });

  it("treats a date-time without a zone as UTC", () => {
    expect(formatGoogleReviewDate("2026-10-15T03:30:00")).toBe("Oct 14, 2026");
    expect(formatGoogleReviewDate("2026-10-15 03:30:00")).toBe("Oct 14, 2026");
  });

  it("returns an empty string for missing or invalid timestamps", () => {
    expect(formatGoogleReviewDate(null)).toBe("");
    expect(formatGoogleReviewDate(undefined)).toBe("");
    expect(formatGoogleReviewDate("")).toBe("");
    expect(formatGoogleReviewDate("   ")).toBe("");
    expect(formatGoogleReviewDate("not a date")).toBe("");
    expect(formatGoogleReviewDate("2026-13-45T99:00:00Z")).toBe("");
  });

  it("returns the same date in every browser time zone", () => {
    const inputs = [
      "2026-10-15T03:30:00.000Z",
      "2026-10-15T03:30:00",
      "2027-01-02T05:30:00Z",
      "2026-03-08T05:59:00Z",
      "2026-11-01T04:59:00Z",
    ];
    for (const zone of ZONES) {
      process.env.TZ = zone;
      expect(inputs.map(formatGoogleReviewDate)).toEqual([
        "Oct 14, 2026",
        "Oct 14, 2026",
        "Jan 1, 2027",
        "Mar 7, 2026",
        "Oct 31, 2026",
      ]);
    }
  });
});

describe("GoogleReviewsCarousel review dates", () => {
  const reviews: PublicFeaturedReview[] = [
    {
      id: "rev-1",
      reviewerDisplayName: "Alice M.",
      reviewerPhotoUrl: null,
      starRating: 5,
      reviewText: "Spotless kitchen.",
      reviewCreatedAt: "2026-10-15T03:30:00.000Z",
      displayOrder: 1,
    },
    {
      id: "rev-2",
      reviewerDisplayName: "Carlos R.",
      reviewerPhotoUrl: null,
      starRating: 5,
      reviewText: "Great clean.",
      reviewCreatedAt: "not a date",
      displayOrder: 2,
    },
  ];

  for (const variant of ["default", "reference"] as const) {
    it(`renders Central Time dates and survives invalid dates (${variant})`, () => {
      const outputs = ZONES.map((zone) => {
        process.env.TZ = zone;
        return renderToStaticMarkup(
          createElement(GoogleReviewsCarousel, {
            reviews,
            overallRating: 4.9,
            totalReviewCount: 42,
            listingUrl: null,
            variant,
          })
        );
      });
      for (const html of outputs) {
        expect(html).toContain("Oct 14, 2026");
        expect(html).not.toContain("Oct 15, 2026");
        expect(html).not.toContain("Invalid Date");
      }
      expect(new Set(outputs).size).toBe(1);
    });
  }
});
