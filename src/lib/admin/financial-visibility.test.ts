import { describe, expect, it } from "vitest";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import { resolveCustomerBookingPrice } from "@/lib/pricing/customer-booking-price";
import type { CalculationInput, CalculationResult } from "@/lib/pricing/types";
import {
  deriveMoveFloorAmount,
  resolveAdminListPriceDisplay,
  resolveAdminPricingBreakdown,
  resolveFinalScopeEstimateCopy,
  resolvePaymentHistoryEntry,
  resolvePrepaidPackageSummary,
  resolveRecurringPlanSummary,
  getRecurringScheduleLabel,
} from "./financial-visibility";

/** LJAMARRO-style Complete Move — matches quote dceb392b figures. */
function ljamarrStyleResult(): CalculationResult {
  return calculateEstimate({
    propertyKind: "home",
    cleaningType: "move",
    condition: "moderate",
    sizeTier: "4br_plus",
    rooms: { bedrooms: 4, fullBathrooms: 3, halfBathrooms: 0 },
    squareFeet: 2500,
    zip: "75056",
    frequency: "one_time",
    isPrepaidPackage: false,
    visitCount: 1,
    addOnIds: [],
    movePackageLevel: "complete",
    moveDirection: "move_out",
    firstCleaningEligible: true,
    asOf: new Date("2026-12-15T12:00:00-06:00"),
  } satisfies CalculationInput);
}

describe("resolveAdminListPriceDisplay", () => {
  it("shows Booked price for a known one-time booking total", () => {
    const display = resolveAdminListPriceDisplay({
      isPrepaidPackage: false,
      isRecurring: false,
      bookedTotal: 435,
      quotedRangeLower: 405,
      quotedRangeUpper: 435,
      visitPricing: null,
      recurringApprovedBaseAmount: null,
    });
    expect(display).toEqual({
      kind: "booked_price",
      amount: 435,
      label: "Booked price: $435",
    });
  });

  it("shows confirmed service_visit_pricing for one-time visits with no linked booking", () => {
    const display = resolveAdminListPriceDisplay({
      isPrepaidPackage: false,
      isRecurring: false,
      bookedTotal: null,
      quotedRangeLower: null,
      quotedRangeUpper: null,
      visitPricing: {
        priceStatus: "confirmed",
        totalAmount: 435,
        amountDueFromCustomer: 435,
        paymentStatus: "awaiting_completion",
      },
      recurringApprovedBaseAmount: null,
    });
    expect(display.kind).toBe("booked_price");
    expect(display).toMatchObject({ amount: 435, label: "Booked price: $435" });
  });

  it("shows Covered by prepaid package when no unpaid extras", () => {
    const display = resolveAdminListPriceDisplay({
      isPrepaidPackage: true,
      isRecurring: false,
      bookedTotal: null,
      quotedRangeLower: null,
      quotedRangeUpper: null,
      visitPricing: {
        priceStatus: "estimated",
        totalAmount: 0,
        amountDueFromCustomer: 0,
        paymentStatus: "not_applicable",
      },
      recurringApprovedBaseAmount: null,
    });
    expect(display).toEqual({
      kind: "covered_by_prepaid",
      label: "Covered by prepaid package",
    });
  });

  it("shows Scheduled visit price for recurring visits", () => {
    const display = resolveAdminListPriceDisplay({
      isPrepaidPackage: false,
      isRecurring: true,
      bookedTotal: 200,
      quotedRangeLower: null,
      quotedRangeUpper: null,
      visitPricing: null,
      recurringApprovedBaseAmount: 250,
    });
    expect(display).toEqual({
      kind: "scheduled_visit_price",
      amount: 250,
      label: "Scheduled visit price: $250",
    });
  });

  it("shows Final total when pricing is confirmed/paid", () => {
    const display = resolveAdminListPriceDisplay({
      isPrepaidPackage: false,
      isRecurring: false,
      bookedTotal: 435,
      quotedRangeLower: null,
      quotedRangeUpper: null,
      visitPricing: {
        priceStatus: "confirmed",
        totalAmount: 435,
        amountDueFromCustomer: 435,
        paymentStatus: "paid",
      },
      recurringApprovedBaseAmount: null,
    });
    expect(display).toEqual({
      kind: "final_total",
      amount: 435,
      label: "Final total: $435",
    });
  });

  it("shows Price not yet available when nothing is known", () => {
    const display = resolveAdminListPriceDisplay({
      isPrepaidPackage: false,
      isRecurring: false,
      bookedTotal: null,
      quotedRangeLower: null,
      quotedRangeUpper: null,
      visitPricing: null,
      recurringApprovedBaseAmount: null,
    });
    expect(display).toEqual({
      kind: "price_not_yet_available",
      label: "Price not yet available",
    });
  });
});

describe("resolveFinalScopeEstimateCopy", () => {
  it("replaces No estimate yet with Covered by prepaid / scheduled / not available", () => {
    expect(
      resolveFinalScopeEstimateCopy({
        bookedTotal: null,
        hasVisitPricing: false,
        isPrepaidPackage: true,
        isRecurring: false,
      })
    ).toEqual({ kind: "prepaid_covered", label: "Covered by prepaid package" });

    expect(
      resolveFinalScopeEstimateCopy({
        bookedTotal: null,
        hasVisitPricing: false,
        isPrepaidPackage: false,
        isRecurring: true,
        recurringApprovedBaseAmount: 250,
      })
    ).toEqual({
      kind: "recurring_scheduled",
      amount: 250,
      label: "Scheduled visit price: $250",
    });

    expect(
      resolveFinalScopeEstimateCopy({
        bookedTotal: null,
        hasVisitPricing: false,
        isPrepaidPackage: false,
        isRecurring: false,
      })
    ).toEqual({ kind: "price_not_yet_available", label: "Price not yet available" });
  });

  it("keeps one-time baseline for booked totals without visit pricing", () => {
    expect(
      resolveFinalScopeEstimateCopy({
        bookedTotal: 435,
        hasVisitPricing: false,
        isPrepaidPackage: false,
        isRecurring: false,
      })
    ).toEqual({
      kind: "one_time_baseline",
      bookedTotal: 435,
      additionalCharges: 0,
      adjustments: 0,
      totalToSend: 435,
    });
  });
});

describe("resolvePrepaidPackageSummary", () => {
  it("computes visits used/remaining and $0 to collect when fully covered", () => {
    const summary = resolvePrepaidPackageSummary({
      packageStatus: "active",
      packageTotalPaid: 1350,
      purchasedVisitCount: 6,
      remainingVisitCount: 4,
      effectivePricePerVisit: 225,
      additionalServicesAmount: 0,
    });
    expect(summary).toMatchObject({
      packagePaid: 1350,
      packagePaidVerified: true,
      totalVisits: 6,
      visitsUsed: 2,
      visitsRemaining: 4,
      valuePerVisit: 225,
      paymentCoverage: "Prepaid",
      additionalServices: 0,
      amountToCollect: 0,
    });
  });

  it("amount to collect equals unpaid extra services only", () => {
    const summary = resolvePrepaidPackageSummary({
      packageStatus: "active",
      packageTotalPaid: 1350,
      purchasedVisitCount: 6,
      remainingVisitCount: 4,
      effectivePricePerVisit: 225,
      additionalServicesAmount: 30,
    });
    expect(summary.amountToCollect).toBe(30);
    expect(summary.additionalServices).toBe(30);
  });

  it("does not treat missing packageTotalPaid as a verified payment", () => {
    const summary = resolvePrepaidPackageSummary({
      packageStatus: "active",
      packageTotalPaid: null,
      purchasedVisitCount: 6,
      remainingVisitCount: 6,
      effectivePricePerVisit: 225,
      additionalServicesAmount: 0,
    });
    expect(summary.packagePaidVerified).toBe(false);
    expect(summary.packagePaid).toBeNull();
  });
});

describe("resolveRecurringPlanSummary", () => {
  it("distinguishes first-visit promotional price from regular visit price", () => {
    const first = resolveRecurringPlanSummary({
      frequency: "biweekly",
      visitNumber: 1,
      firstVisitPrice: 200,
      firstVisitDiscount: 50,
      regularVisitPrice: 250,
      thisVisitExtras: 0,
      currentVisitTotal: 200,
    });
    expect(first.frequencyLabel).toBe("Biweekly");
    expect(first.scheduleLabel).toBe("Every 14 days");
    expect(first.isFirstVisit).toBe(true);
    expect(first.currentVisitTotal).toBe(200);

    const later = resolveRecurringPlanSummary({
      frequency: "biweekly",
      visitNumber: 3,
      firstVisitPrice: 200,
      firstVisitDiscount: 50,
      regularVisitPrice: 250,
      thisVisitExtras: 30,
      currentVisitTotal: null,
    });
    expect(later.isFirstVisit).toBe(false);
    expect(later.regularVisitPrice).toBe(250);
    expect(later.thisVisitExtras).toBe(30);
    expect(later.currentVisitTotal).toBe(280);
  });

  it("getRecurringScheduleLabel maps cadence to day intervals", () => {
    expect(getRecurringScheduleLabel("weekly")).toBe("Every 7 days");
    expect(getRecurringScheduleLabel("every_4_weeks")).toBe("Every 28 days");
  });
});

describe("resolvePaymentHistoryEntry", () => {
  it("maps Stripe paid payment with tax and tip", () => {
    const entry = resolvePaymentHistoryEntry({
      paymentMethodType: "stripe_card",
      status: "paid",
      paidAt: new Date("2026-12-28T15:00:00Z"),
      approvedAmount: 435,
      taxAmount: 35.89,
      tipAmount: 20,
      totalAmount: 490.89,
      refundedAmount: 0,
    });
    expect(entry.paymentMethod).toBe("Stripe");
    expect(entry.paymentStatus).toBe("Paid");
    expect(entry.serviceAmount).toBe(435);
    expect(entry.taxAmount).toBe(35.89);
    expect(entry.tipAmount).toBe(20);
    expect(entry.netReceived).toBe(490.89);
    expect(entry.outstandingBalance).toBe(0);
  });

  it("never treats a refund as a new outstanding balance", () => {
    const partial = resolvePaymentHistoryEntry({
      paymentMethodType: "stripe_card",
      status: "partially_refunded",
      paidAt: new Date("2026-12-28T15:00:00Z"),
      approvedAmount: 435,
      taxAmount: 0,
      tipAmount: 0,
      totalAmount: 435,
      refundedAmount: 100,
      amountDueFromCustomer: 435,
    });
    expect(partial.amountRefunded).toBe(100);
    expect(partial.netReceived).toBe(335);
    expect(partial.outstandingBalance).toBe(0);

    const full = resolvePaymentHistoryEntry({
      paymentMethodType: "cash",
      status: "refunded",
      paidAt: new Date("2026-12-28T15:00:00Z"),
      approvedAmount: 200,
      taxAmount: 0,
      tipAmount: 0,
      totalAmount: 200,
      refundedAmount: 200,
    });
    expect(full.netReceived).toBe(0);
    expect(full.outstandingBalance).toBe(0);
  });

  it("maps Cash and Zelle pending payments with outstanding balance", () => {
    const cash = resolvePaymentHistoryEntry({
      paymentMethodType: "cash",
      status: "created",
      paidAt: null,
      createdAt: new Date("2026-12-28T12:00:00Z"),
      approvedAmount: 435,
      taxAmount: null,
      tipAmount: null,
      totalAmount: null,
      refundedAmount: 0,
      amountDueFromCustomer: 435,
    });
    expect(cash.paymentMethod).toBe("Cash");
    expect(cash.paymentStatus).toBe("Pending");
    expect(cash.outstandingBalance).toBe(435);
    expect(cash.netReceived).toBe(0);

    const zelle = resolvePaymentHistoryEntry({
      paymentMethodType: "zelle",
      status: "failed",
      paidAt: null,
      approvedAmount: 435,
      taxAmount: null,
      tipAmount: null,
      totalAmount: null,
      refundedAmount: 0,
      amountDueFromCustomer: 435,
    });
    expect(zelle.paymentMethod).toBe("Zelle");
    expect(zelle.paymentStatus).toBe("Failed");
    expect(zelle.outstandingBalance).toBe(435);
  });
});

describe("resolveAdminPricingBreakdown — LJAMARRO-style (quote dceb392b figures)", () => {
  it("traces move floor + Complete + displayed adjustment without inventing labels", () => {
    const result = ljamarrStyleResult();

    // Guard: these are the exact figures from the planner / production case.
    expect(result.preDiscountTotal).toBe(289);
    expect(result.firstCleaningDiscount).toBeCloseTo(49.8);
    expect(result.moveEquivalentDeepTotal).toBeCloseTo(338.2);
    expect(result.moveFloorApplied).toBe(true);
    expect(result.moveCompleteUpgrade).toBe(65);
    expect(result.calculatedTotal).toBeCloseTo(403.2);
    expect(resolveCustomerBookingPrice(result)).toBe(435);

    const floor = deriveMoveFloorAmount(result);
    expect(floor).toBeCloseTo(99); // 338.2 − (289 − 49.8)

    const breakdown = resolveAdminPricingBreakdown({
      result,
      customerBookingPrice: resolveCustomerBookingPrice(result),
    });

    expect(breakdown.missingSnapshot).toBe(false);
    expect(breakdown.internalCalculatedTotal).toBeCloseTo(403.2);
    expect(breakdown.customerBookingPrice).toBe(435);
    expect(breakdown.displayedPriceAdjustment).toBeCloseTo(31.8);

    const byKey = Object.fromEntries(breakdown.lines.map((l) => [l.key, l]));
    expect(byKey.pre_discount_total.amount).toBe(289);
    expect(byKey.first_cleaning_discount.amount).toBeCloseTo(49.8);
    expect(byKey.first_cleaning_discount.sign).toBe("subtract");
    expect(byKey.move_floor.label).toBe("Move-In/Move-Out minimum (equivalent Deep Cleaning)");
    expect(byKey.move_floor.amount).toBeCloseTo(99);
    expect(byKey.complete_upgrade.amount).toBe(65);
    expect(byKey.internal_calculated_total.amount).toBeCloseTo(403.2);
    expect(byKey.displayed_price_adjustment.amount).toBeCloseTo(31.8);
    expect(byKey.customer_booking_price.amount).toBe(435);

    // Never invent an "unreconciled" label when moveFloorApplied explains the gap.
    expect(breakdown.lines.some((l) => /unreconciled/i.test(l.label))).toBe(false);
  });

  it("omits move-floor line when moveFloorApplied is false", () => {
    const result = calculateEstimate({
      propertyKind: "home",
      cleaningType: "move",
      condition: "light",
      sizeTier: "studio_1ba",
      zip: "75056",
      frequency: "one_time",
      isPrepaidPackage: false,
      visitCount: 1,
      addOnIds: [],
      movePackageLevel: "basic",
      moveDirection: "move_out",
      firstCleaningEligible: true,
      asOf: new Date("2026-08-15T12:00:00-05:00"),
    });
    expect(result.moveFloorApplied).toBe(false);
    const breakdown = resolveAdminPricingBreakdown({ result });
    expect(breakdown.lines.some((l) => l.key === "move_floor")).toBe(false);
  });

  it("returns missingSnapshot when no calculatedTotal is saved", () => {
    expect(resolveAdminPricingBreakdown({ result: null }).missingSnapshot).toBe(true);
    expect(resolveAdminPricingBreakdown({ result: { basePrice: 100 } }).missingSnapshot).toBe(true);
  });
});
