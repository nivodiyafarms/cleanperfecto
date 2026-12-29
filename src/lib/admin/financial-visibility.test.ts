import { describe, expect, it } from "vitest";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import { resolveCustomerBookingPrice } from "@/lib/pricing/customer-booking-price";
import type { CalculationInput, CalculationResult } from "@/lib/pricing/types";
import {
  buildAdminPaymentHistoryView,
  deriveMoveFloorAmount,
  resolveAdminListPriceDisplay,
  resolveAdminPricingBreakdown,
  resolveAmountToCollect,
  resolveFinalScopeEstimateCopy,
  resolvePaymentHistoryEntry,
  resolvePrepaidPackageSummary,
  resolveRecurringFrequencyDisplay,
  resolveRecurringPlanSummary,
  resolveTrustworthyPaymentDate,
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

describe("resolveAmountToCollect", () => {
  it("recurring $120 service paid $129.90 including tax → $0 to collect", () => {
    const result = resolveAmountToCollect({
      isPrepaidPackage: false,
      paymentStatus: "paid",
      paymentAttemptStatus: "paid",
      amountDueFromCustomer: 120,
      referralCreditAmount: 0,
    });
    expect(result).toEqual({ kind: "zero", amount: 0, label: "$0.00" });
  });

  it("paid $2.27 then refunded $2.00 → $0 to collect (refund never creates a new balance)", () => {
    const result = resolveAmountToCollect({
      isPrepaidPackage: false,
      paymentStatus: "partially_refunded",
      paymentAttemptStatus: "partially_refunded",
      // amountDueFromCustomer alone must never prove money is still owed
      amountDueFromCustomer: 2.27,
    });
    expect(result.kind).toBe("zero");
    expect(result.amount).toBe(0);
  });

  it("fully refunded → $0 to collect", () => {
    expect(
      resolveAmountToCollect({
        isPrepaidPackage: false,
        paymentStatus: "refunded",
        amountDueFromCustomer: 100,
      }).amount
    ).toBe(0);
  });

  it("no_payment_due → $0 to collect", () => {
    expect(
      resolveAmountToCollect({
        isPrepaidPackage: true,
        packagePaidVerified: true,
        paymentStatus: "no_payment_due",
        amountDueFromCustomer: 0,
      })
    ).toEqual({ kind: "zero", amount: 0, label: "$0.00" });
  });

  it("prepaid visit without extras → $0 to collect", () => {
    const result = resolveAmountToCollect({
      isPrepaidPackage: true,
      packagePaidVerified: true,
      paymentStatus: "not_applicable",
      amountDueFromCustomer: 0,
    });
    expect(result).toEqual({ kind: "zero", amount: 0, label: "$0.00" });
  });

  it("prepaid visit with $30 unpaid extras → $30 before applicable tax/credits", () => {
    const result = resolveAmountToCollect({
      isPrepaidPackage: true,
      packagePaidVerified: true,
      paymentStatus: "awaiting_completion",
      amountDueFromCustomer: 30,
    });
    expect(result).toEqual({ kind: "amount", amount: 30, label: "$30" });
  });

  it("same extras paid → $0 to collect", () => {
    expect(
      resolveAmountToCollect({
        isPrepaidPackage: true,
        packagePaidVerified: true,
        paymentStatus: "paid",
        amountDueFromCustomer: 30,
      }).amount
    ).toBe(0);
  });

  it("same extras refunded → $0 to collect", () => {
    expect(
      resolveAmountToCollect({
        isPrepaidPackage: true,
        packagePaidVerified: true,
        paymentStatus: "refunded",
        paymentAttemptStatus: "refunded",
        amountDueFromCustomer: 30,
      }).amount
    ).toBe(0);
  });

  it("processing payments show Payment processing, not a collection amount", () => {
    const result = resolveAmountToCollect({
      isPrepaidPackage: false,
      paymentStatus: "processing",
      amountDueFromCustomer: 120,
    });
    expect(result).toEqual({ kind: "processing", amount: 0, label: "Payment processing" });
  });

  it("accounts for referral credits against outstanding due", () => {
    const result = resolveAmountToCollect({
      isPrepaidPackage: false,
      paymentStatus: "awaiting_payment",
      amountDueFromCustomer: 100,
      referralCreditAmount: 25,
    });
    expect(result).toEqual({ kind: "amount", amount: 75, label: "$75" });
  });

  it("unpaid recurring visit uses outstanding visit amount", () => {
    const result = resolveAmountToCollect({
      isPrepaidPackage: false,
      paymentStatus: "awaiting_payment",
      amountDueFromCustomer: 120,
    });
    expect(result.kind).toBe("amount");
    expect(result.amount).toBe(120);
  });
});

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

  it("shows Covered by prepaid only when package payment is verified", () => {
    const verified = resolveAdminListPriceDisplay({
      isPrepaidPackage: true,
      isRecurring: false,
      packagePaidVerified: true,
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
    expect(verified).toEqual({
      kind: "covered_by_prepaid",
      label: "Covered by prepaid package",
    });

    const unverified = resolveAdminListPriceDisplay({
      isPrepaidPackage: true,
      isRecurring: false,
      packagePaidVerified: false,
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
    expect(unverified.kind).toBe("price_not_yet_available");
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
    expect(display.kind).toBe("scheduled_visit_price");
    expect(display).toMatchObject({ amount: 250 });
  });

  it("uses Final total only after payment has settled", () => {
    const unpaid = resolveAdminListPriceDisplay({
      isPrepaidPackage: false,
      isRecurring: false,
      bookedTotal: 435,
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
    expect(unpaid.kind).toBe("booked_price");

    const settled = resolveAdminListPriceDisplay({
      isPrepaidPackage: false,
      isRecurring: false,
      bookedTotal: 435,
      quotedRangeLower: null,
      quotedRangeUpper: null,
      visitPricing: {
        priceStatus: "confirmed",
        totalAmount: 435,
        amountDueFromCustomer: 0,
        paymentStatus: "paid",
      },
      recurringApprovedBaseAmount: null,
    });
    expect(settled.kind).toBe("final_total");
    expect(settled).toMatchObject({ amount: 435 });
  });
});

describe("resolveFinalScopeEstimateCopy", () => {
  it("prepaid covered only when package payment is verified", () => {
    expect(
      resolveFinalScopeEstimateCopy({
        bookedTotal: null,
        hasVisitPricing: false,
        isPrepaidPackage: true,
        isRecurring: false,
        packagePaidVerified: true,
      })
    ).toEqual({ kind: "prepaid_covered", label: "Covered by prepaid package" });

    expect(
      resolveFinalScopeEstimateCopy({
        bookedTotal: null,
        hasVisitPricing: false,
        isPrepaidPackage: true,
        isRecurring: false,
        packagePaidVerified: false,
      }).kind
    ).toBe("price_not_yet_available");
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
      paymentStatus: "not_applicable",
    });
    expect(summary.packagePaidVerified).toBe(true);
    expect(summary.paymentCoverage).toBe("Prepaid");
    expect(summary.amountToCollect.kind).toBe("zero");
    expect(summary.amountToCollect.amount).toBe(0);
  });

  it("amount to collect equals unpaid extra services only", () => {
    const summary = resolvePrepaidPackageSummary({
      packageStatus: "active",
      packageTotalPaid: 1350,
      purchasedVisitCount: 6,
      remainingVisitCount: 4,
      effectivePricePerVisit: 225,
      additionalServicesAmount: 30,
      paymentStatus: "awaiting_completion",
    });
    expect(summary.additionalServices).toBe(30);
    expect(summary.amountToCollect.amount).toBe(30);
  });

  it("does not treat missing packageTotalPaid or cancelled packages as covered", () => {
    const missing = resolvePrepaidPackageSummary({
      packageStatus: "active",
      packageTotalPaid: null,
      purchasedVisitCount: 6,
      remainingVisitCount: 6,
      effectivePricePerVisit: 225,
      additionalServicesAmount: 0,
    });
    expect(missing.packagePaidVerified).toBe(false);
    expect(missing.paymentCoverage).toBe("Unverified");

    const cancelled = resolvePrepaidPackageSummary({
      packageStatus: "cancelled",
      packageTotalPaid: 1350,
      purchasedVisitCount: 6,
      remainingVisitCount: 4,
      effectivePricePerVisit: 225,
      additionalServicesAmount: 0,
    });
    expect(cancelled.packagePaidVerified).toBe(false);
    expect(cancelled.paymentCoverage).toBe("Unverified");
  });
});

describe("resolveRecurringPlanSummary + cadence", () => {
  it("distinguishes first-visit promotional price from regular visit price", () => {
    const first = resolveRecurringPlanSummary({
      frequency: "biweekly",
      visitNumber: 1,
      firstVisitPrice: 200,
      firstVisitDiscount: 50,
      regularVisitPrice: 250,
      thisVisitExtras: 0,
      currentVisitTotal: 200,
      paymentStatus: "awaiting_payment",
      amountDueFromCustomer: 200,
    });
    expect(first.frequencyLabel).toBe("Biweekly");
    expect(first.scheduleLabel).toBe("Every 14 days");
    expect(first.isFirstVisit).toBe(true);
    expect(first.currentVisitTotal).toBe(200);
    expect(first.amountToCollect.amount).toBe(200);

    const later = resolveRecurringPlanSummary({
      frequency: "biweekly",
      visitNumber: 3,
      firstVisitPrice: 200,
      firstVisitDiscount: 50,
      regularVisitPrice: 250,
      thisVisitExtras: 30,
      currentVisitTotal: null,
      paymentStatus: "awaiting_payment",
      amountDueFromCustomer: 280,
    });
    expect(later.isFirstVisit).toBe(false);
    expect(later.regularVisitPrice).toBe(250);
    expect(later.thisVisitExtras).toBe(30);
    // Never substitutes first-visit promo for subsequent visits
    expect(later.currentVisitTotal).toBe(280);
    expect(later.amountToCollect.amount).toBe(280);
  });

  it("generated biweekly visit displays Biweekly when cadence fills missing frequency", () => {
    expect(resolveRecurringFrequencyDisplay(null, "biweekly")).toBe("biweekly");
    expect(resolveRecurringFrequencyDisplay("one_time", "biweekly")).toBe("biweekly");
    expect(resolveRecurringFrequencyDisplay("weekly", "biweekly")).toBe("weekly");

    const summary = resolveRecurringPlanSummary({
      frequency: resolveRecurringFrequencyDisplay(null, "biweekly"),
      visitNumber: 2,
      firstVisitPrice: 120,
      firstVisitDiscount: null,
      regularVisitPrice: 120,
      thisVisitExtras: 0,
      currentVisitTotal: 120,
      paymentStatus: "awaiting_payment",
      amountDueFromCustomer: 120,
    });
    expect(summary.frequencyLabel).toBe("Biweekly");
    expect(summary.scheduleLabel).toBe("Every 14 days");
  });

  it("getRecurringScheduleLabel maps cadence to day intervals", () => {
    expect(getRecurringScheduleLabel("weekly")).toBe("Every 7 days");
    expect(getRecurringScheduleLabel("every_4_weeks")).toBe("Every 28 days");
  });

  it("paid recurring visit → $0 to collect even when amountDue residual exists", () => {
    const summary = resolveRecurringPlanSummary({
      frequency: "biweekly",
      visitNumber: 2,
      firstVisitPrice: 120,
      firstVisitDiscount: null,
      regularVisitPrice: 120,
      thisVisitExtras: 0,
      currentVisitTotal: 120,
      paymentStatus: "paid",
      amountDueFromCustomer: 120,
    });
    expect(summary.currentVisitTotal).toBe(120);
    expect(summary.amountToCollect.amount).toBe(0);
  });
});

describe("Payment History view — dates and outstanding once", () => {
  it("rejects Date(0) / epoch and returns null for UI Date unavailable", () => {
    expect(resolveTrustworthyPaymentDate(new Date(0), null)).toBeNull();
    expect(resolveTrustworthyPaymentDate("1970-01-01T00:00:00.000Z", null)).toBeNull();
    expect(resolveTrustworthyPaymentDate(null, null)).toBeNull();
    expect(resolveTrustworthyPaymentDate(new Date("2026-12-28T15:00:00Z"), null)).toBe(
      "2026-12-28T15:00:00.000Z"
    );
  });

  it("historical attempt without timestamp → paymentDate null (no 1969 date)", () => {
    const entry = resolvePaymentHistoryEntry({
      paymentMethodType: "zelle",
      status: "failed",
      paidAt: null,
      createdAt: new Date(0),
      approvedAmount: 120,
      taxAmount: null,
      tipAmount: null,
      totalAmount: null,
      refundedAmount: 0,
      isCurrentAttempt: false,
    });
    expect(entry.paymentDate).toBeNull();
    expect(entry.isCurrentAttempt).toBe(false);
  });

  it("multiple payment attempts show outstanding balance once at visit level", () => {
    const view = buildAdminPaymentHistoryView({
      currentPayment: {
        paymentMethodType: "stripe_card",
        status: "created",
        paidAt: null,
        createdAt: new Date("2026-12-28T18:00:00Z"),
        approvedAmount: 120,
        taxAmount: null,
        tipAmount: null,
        totalAmount: null,
        refundedAmount: 0,
      },
      priorAttempts: [
        {
          paymentMethodType: "zelle",
          status: "failed",
          paidAt: null,
          createdAt: null,
          approvedAmount: 120,
          taxAmount: null,
          tipAmount: null,
          totalAmount: null,
          refundedAmount: 0,
        },
        {
          paymentMethodType: "cash",
          status: "canceled",
          paidAt: null,
          createdAt: new Date(0),
          approvedAmount: 120,
          taxAmount: null,
          tipAmount: null,
          totalAmount: null,
          refundedAmount: 0,
        },
      ],
      isPrepaidPackage: false,
      visitPaymentStatus: "awaiting_payment",
      amountDueFromCustomer: 120,
    });

    expect(view.entries).toHaveLength(3);
    expect(view.entries.filter((e) => e.isCurrentAttempt)).toHaveLength(1);
    expect(view.entries.some((e) => e.paymentDate === null)).toBe(true);
    // Outstanding once — never repeated on historical rows
    expect(view.visitOutstandingBalance).toBe(120);
    expect(view.amountToCollect.amount).toBe(120);
    expect(view.entries.every((e) => !("outstandingBalance" in e))).toBe(true);
  });

  it("partial refund retains net received and never invents outstanding", () => {
    const view = buildAdminPaymentHistoryView({
      currentPayment: {
        paymentMethodType: "stripe_card",
        status: "partially_refunded",
        paidAt: new Date("2026-12-28T15:00:00Z"),
        approvedAmount: 2.27,
        taxAmount: 0,
        tipAmount: 0,
        totalAmount: 2.27,
        refundedAmount: 2.0,
      },
      priorAttempts: [],
      isPrepaidPackage: false,
      visitPaymentStatus: "partially_refunded",
      amountDueFromCustomer: 0.27,
    });
    expect(view.entries[0].netReceived).toBeCloseTo(0.27);
    expect(view.entries[0].amountRefunded).toBe(2);
    expect(view.amountToCollect.amount).toBe(0);
    expect(view.visitOutstandingBalance).toBe(0);
  });

  it("maps Stripe / Cash / Zelle payment methods", () => {
    expect(
      resolvePaymentHistoryEntry({
        paymentMethodType: "stripe_card",
        status: "paid",
        paidAt: new Date("2026-12-28T15:00:00Z"),
        approvedAmount: 435,
        taxAmount: 35.89,
        tipAmount: 20,
        totalAmount: 490.89,
        refundedAmount: 0,
        isCurrentAttempt: true,
      })
    ).toMatchObject({
      paymentMethod: "Stripe",
      paymentStatus: "Paid",
      netReceived: 490.89,
      isCurrentAttempt: true,
    });

    expect(
      resolvePaymentHistoryEntry({
        paymentMethodType: "cash",
        status: "created",
        paidAt: null,
        createdAt: new Date("2026-12-28T12:00:00Z"),
        approvedAmount: 100,
        taxAmount: null,
        tipAmount: null,
        totalAmount: null,
        refundedAmount: 0,
      }).paymentMethod
    ).toBe("Cash");
  });
});

describe("resolveAdminPricingBreakdown — LJAMARRO-style (quote dceb392b figures)", () => {
  it("traces move floor + Complete + displayed adjustment without inventing labels", () => {
    const result = ljamarrStyleResult();

    expect(result.preDiscountTotal).toBe(289);
    expect(result.firstCleaningDiscount).toBeCloseTo(49.8);
    expect(result.moveEquivalentDeepTotal).toBeCloseTo(338.2);
    expect(result.moveFloorApplied).toBe(true);
    expect(result.moveCompleteUpgrade).toBe(65);
    expect(result.calculatedTotal).toBeCloseTo(403.2);
    expect(resolveCustomerBookingPrice(result)).toBe(435);

    const floor = deriveMoveFloorAmount(result);
    expect(floor).toBeCloseTo(99);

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
