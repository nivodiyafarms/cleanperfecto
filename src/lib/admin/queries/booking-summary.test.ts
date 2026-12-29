import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  getCleaningTypeLabel,
  getFrequencyLabel,
  getPropertyTypeLabel,
  getConditionLabel,
  getSizeTierLabel,
  classifyBookingType,
  resolveFinalScopeBaselineDisplay,
  selectionChangedFromSnapshots,
} from "./booking-summary";
import type { PricingSnapshotLike } from "@/lib/quote/extras-lines";
import type { AddOnId } from "@/lib/pricing/types";

describe("getCleaningTypeLabel", () => {
  it("returns 'Move-In/Move-Out Cleaning' for 'move'", () => {
    expect(getCleaningTypeLabel("move")).toBe("Move-In/Move-Out Cleaning");
  });

  it("returns '—' for null", () => {
    expect(getCleaningTypeLabel(null)).toBe("—");
  });
});

describe("getFrequencyLabel", () => {
  it("returns 'One-time' for 'one_time'", () => {
    expect(getFrequencyLabel("one_time")).toBe("One-time");
  });

  it("returns 'Every 2 weeks' for 'biweekly'", () => {
    expect(getFrequencyLabel("biweekly")).toBe("Every 2 weeks");
  });
});

describe("getPropertyTypeLabel / getConditionLabel / getSizeTierLabel", () => {
  it("maps known values and null/undefined to em dash", () => {
    expect(getPropertyTypeLabel("home")).toBe("Home");
    expect(getPropertyTypeLabel(null)).toBe("—");
    expect(getConditionLabel("moderate")).toBe("Moderate");
    expect(getConditionLabel(undefined)).toBe("—");
    expect(getSizeTierLabel("3br_2ba")).toBe("3 Bedroom / 2 Bath");
  });
});

describe("classifyBookingType", () => {
  it("classifies a normal request with undefined prepaid/recurring IDs as one_time", () => {
    expect(
      classifyBookingType({
        bookingType: "one_time",
        frequency: "one_time",
        prepaidPackageId: undefined,
        recurringScheduleId: undefined,
        isAgreedQuote: false,
      })
    ).toBe("one_time");
  });

  it("treats null and empty-string IDs as absent (not prepaid/recurring)", () => {
    expect(
      classifyBookingType({
        bookingType: null,
        frequency: "one_time",
        prepaidPackageId: null,
        recurringScheduleId: "",
        isAgreedQuote: false,
      })
    ).toBe("one_time");
  });

  it("classifies prepaidPackageId as prepaid_package even with weekly frequency", () => {
    expect(
      classifyBookingType({
        bookingType: null,
        frequency: "weekly",
        prepaidPackageId: "pkg-123",
        recurringScheduleId: null,
        isAgreedQuote: false,
      })
    ).toBe("prepaid_package");
  });

  it("classifies recurringScheduleId as recurring (not one_time)", () => {
    expect(
      classifyBookingType({
        bookingType: null,
        frequency: "biweekly",
        prepaidPackageId: null,
        recurringScheduleId: "sched-123",
        isAgreedQuote: false,
      })
    ).toBe("recurring");
  });

  it("classifies agreed quotes distinctly from the original range path", () => {
    expect(
      classifyBookingType({
        bookingType: null,
        frequency: "one_time",
        prepaidPackageId: null,
        recurringScheduleId: null,
        isAgreedQuote: true,
      })
    ).toBe("agreed_quote");
  });

  it("classifies recurring before agreed-quote so recurring agreed visits never get one-time amounts", () => {
    expect(
      classifyBookingType({
        bookingType: null,
        frequency: "biweekly",
        prepaidPackageId: null,
        recurringScheduleId: "sched-agreed-1",
        isAgreedQuote: true,
      })
    ).toBe("recurring");

    expect(
      resolveFinalScopeBaselineDisplay({
        bookedTotal: 450,
        hasVisitPricing: false,
        isPrepaidPackage: false,
        isRecurring: true,
      }).kind
    ).toBe("recurring_scheduled");
  });
});

describe("resolveFinalScopeBaselineDisplay", () => {
  it("$435 one-time booking without visit pricing shows $435 / $0 / $0 / $435", () => {
    const display = resolveFinalScopeBaselineDisplay({
      bookedTotal: 435,
      hasVisitPricing: false,
      isPrepaidPackage: false,
      isRecurring: false,
    });
    expect(display).toEqual({
      kind: "one_time_baseline",
      bookedTotal: 435,
      additionalCharges: 0,
      adjustments: 0,
      totalToSend: 435,
    });
  });

  it("existing visit pricing takes precedence (baseline helper yields unavailable)", () => {
    const display = resolveFinalScopeBaselineDisplay({
      bookedTotal: 435,
      hasVisitPricing: true,
      isPrepaidPackage: false,
      isRecurring: false,
    });
    expect(display.kind).toBe("price_not_yet_available");
  });

  it("prepaid visits show Covered by prepaid only when package payment is verified", () => {
    const verified = resolveFinalScopeBaselineDisplay({
      bookedTotal: 134,
      hasVisitPricing: false,
      isPrepaidPackage: true,
      isRecurring: false,
      packagePaidVerified: true,
    });
    expect(verified).toEqual({
      kind: "prepaid_covered",
      label: "Covered by prepaid package",
    });

    const unverified = resolveFinalScopeBaselineDisplay({
      bookedTotal: 134,
      hasVisitPricing: false,
      isPrepaidPackage: true,
      isRecurring: false,
      packagePaidVerified: false,
    });
    expect(unverified.kind).toBe("price_not_yet_available");
  });

  it("recurring visits show scheduled visit price instead of No estimate yet", () => {
    const display = resolveFinalScopeBaselineDisplay({
      bookedTotal: 165,
      hasVisitPricing: false,
      isPrepaidPackage: false,
      isRecurring: true,
      recurringApprovedBaseAmount: 250,
    });
    expect(display).toEqual({
      kind: "recurring_scheduled",
      amount: 250,
      label: "Scheduled visit price: $250",
    });
  });

  it("missing booked total yields Price not yet available", () => {
    expect(
      resolveFinalScopeBaselineDisplay({
        bookedTotal: null,
        hasVisitPricing: false,
        isPrepaidPackage: false,
        isRecurring: false,
      })
    ).toEqual({
      kind: "price_not_yet_available",
      label: "Price not yet available",
    });
  });
});

describe("visit page removes duplicate booking fetch", () => {
  it("passes preloadedBookingOrder into resolveBookingSummaryForVisit", () => {
    const source = readFileSync(
      join(process.cwd(), "src/app/admin/(protected)/visits/[visitId]/page.tsx"),
      "utf8"
    );
    expect(source).toContain("preloadedBookingOrder: bookingOrder");
    expect(source).toContain("Do not call findBookingOrderById a second time");
    // One live call + the comment that forbids a second call.
    const findCalls = source.match(/findBookingOrderById/g) ?? [];
    expect(findCalls.length).toBe(2);
    expect(source).not.toMatch(/bookingSummary\.bookingOrder/);
  });
});

describe("Final Scope page: status rows appear exactly once", () => {
  it("Customer approval required and Final Total sent appear once each in the visit page source", () => {
    const source = readFileSync(
      join(process.cwd(), "src/app/admin/(protected)/visits/[visitId]/page.tsx"),
      "utf8"
    );
    const approvalMatches = source.match(/Customer approval required:/g) ?? [];
    const sentMatches = source.match(/Final Total sent:/g) ?? [];
    expect(approvalMatches).toHaveLength(1);
    expect(sentMatches).toHaveLength(1);
  });
});

describe("missing-customer and quote-extras fallback contracts", () => {
  it("resolver source no longer early-returns when customer is missing", () => {
    const source = readFileSync(join(process.cwd(), "src/lib/admin/queries/booking-summary.ts"), "utf8");
    expect(source).toContain("Continue even if customer not found");
    expect(source).not.toMatch(/if \(!customer\) \{\s*return null;/);
    expect(source).toContain("customer?.name ?? \"Unknown customer\"");
  });

  it("BookingSummary shows Originally quoted extras when booking snapshot is unavailable", () => {
    const source = readFileSync(join(process.cwd(), "src/components/admin/BookingSummary.tsx"), "utf8");
    expect(source).toContain("Originally quoted extras");
    expect(source).toContain("isQuoteExtrasFallback");
  });
});

describe("Requests list passes recurringScheduleId", () => {
  it("batch resolver input includes recurringScheduleId from AdminScheduleVisit", () => {
    const requestsPage = readFileSync(join(process.cwd(), "src/app/admin/(protected)/requests/page.tsx"), "utf8");
    const serviceVisits = readFileSync(join(process.cwd(), "src/lib/admin/queries/service-visits.ts"), "utf8");
    expect(serviceVisits).toContain("recurringScheduleId: string | null");
    expect(serviceVisits).toContain("recurring_schedule_id");
    expect(requestsPage).toContain("recurringScheduleId: r.recurringScheduleId");
  });
});

describe("quote detail page booked-total row gating", () => {
  it("quote detail page uses savedBookingTotal and hides the row for prepaid/non-one-time", () => {
    const source = readFileSync(
      join(process.cwd(), "src/app/admin/(protected)/quotes/[quoteId]/page.tsx"),
      "utf8"
    );
    expect(source).toContain("booked.savedBookingTotal");
    expect(source).toContain('booked.bookingType !== "prepaid_package"');
    expect(source).toContain('booked.frequency === "one_time"');
  });
});

describe("selectionChangedFromSnapshots (Move level + extras)", () => {
  function moveSnap(level: "basic" | "complete", addOnIds: AddOnId[] = []): PricingSnapshotLike {
    return {
      input: {
        cleaningType: "move",
        moveDirection: "move_out",
        movePackageLevel: level,
        addOnIds,
        quantifiedAddOns: [],
      },
      result: {
        movePackageLevel: level,
        moveCompleteUpgrade: level === "complete" ? 65 : 0,
        pricedAddOns: [],
        quantifiedAddOns: [],
        includedByCompletePackage: [],
      },
    };
  }

  it("detects Basic → Complete even when extras and totals are unchanged", () => {
    expect(selectionChangedFromSnapshots(moveSnap("basic"), moveSnap("complete"))).toBe(true);
    expect(selectionChangedFromSnapshots(moveSnap("complete"), moveSnap("basic"))).toBe(true);
  });

  it("is false when Move level and extras match", () => {
    expect(selectionChangedFromSnapshots(moveSnap("complete"), moveSnap("complete"))).toBe(false);
    expect(selectionChangedFromSnapshots(moveSnap("basic"), moveSnap("basic"))).toBe(false);
  });

  it("still detects extras-only changes at the same Move level", () => {
    expect(
      selectionChangedFromSnapshots(
        moveSnap("complete"),
        moveSnap("complete", ["inside_oven"])
      )
    ).toBe(true);
  });

  it("admin list/header pages do not append a second · Complete", () => {
    for (const rel of [
      "src/app/admin/(protected)/requests/page.tsx",
      "src/app/admin/(protected)/requests/[visitId]/page.tsx",
      "src/app/admin/(protected)/visits/[visitId]/page.tsx",
    ]) {
      const source = readFileSync(join(process.cwd(), rel), "utf8");
      expect(source).not.toContain('&& " · Complete"');
      expect(source).not.toContain("&& ' · Complete'");
    }
  });
});
