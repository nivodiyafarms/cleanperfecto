import { describe, expect, it } from "vitest";
import { evaluateOutsidePaymentEligibility } from "./outside-payment-eligibility";
import type { ServiceVisitPaymentRow, ServiceVisitPricingRow, ServiceVisitRow } from "@/lib/scheduling/domain-types";

function visit(overrides: Partial<ServiceVisitRow> = {}): ServiceVisitRow {
  return {
    id: "visit-1",
    customerId: "cust-1",
    quoteRequestId: null,
    bookingOrderId: "book-1",
    prepaidPackageId: null,
    recurringScheduleId: null,
    visitNumber: null,
    cleaningType: "standard",
    frequency: "one_time",
    status: "scheduled",
    requestedStartAt: null,
    confirmedAt: new Date(),
    confirmedStartAt: new Date(),
    confirmedEndAt: new Date(),
    estimatedLaborMinutes: null,
    estimatedServiceMinutes: null,
    recommendedCleanerCount: null,
    turnaroundBufferMinutes: null,
    timezone: "America/Chicago",
    workFinishedAt: null,
    completedAt: null,
    cancelledAt: null,
    serviceAddressLine1: null,
    serviceAddressLine2: null,
    serviceCity: null,
    serviceState: null,
    serviceAddressIdentity: null,
    reviewRequestSuppressed: false,
    ...overrides,
  };
}

function pricing(overrides: Partial<ServiceVisitPricingRow> = {}): ServiceVisitPricingRow {
  return {
    id: "price-1",
    serviceVisitId: "visit-1",
    pricingVersion: "v1",
    pricingSnapshot: {},
    baseAmount: 435,
    addOnIds: [],
    addOnAmount: 0,
    customAdjustments: [],
    customChargeAmount: 0,
    customDiscountAmount: 0,
    totalAmount: 435,
    amountDueFromCustomer: 435,
    priceStatus: "confirmed",
    paymentStatus: "awaiting_payment",
    previouslyApprovedAmount: 435,
    requiresCustomerApproval: false,
    confirmedAt: new Date(),
    confirmedBy: "admin:1",
    revisionNumber: 0,
    ...overrides,
  };
}

describe("evaluateOutsidePaymentEligibility", () => {
  const booking = { calculatedTotal: 435, bookingType: "normal", frequency: "one_time" };

  it("allows owner on scheduled one-time with confirmed pricing", () => {
    const result = evaluateOutsidePaymentEligibility({
      isOwner: true,
      visit: visit(),
      pricing: pricing(),
      payment: null,
      booking,
    });
    expect(result.eligible).toBe(true);
    expect(result.serviceAmount).toBe(435);
    expect(result.needsCompletionConfirmation).toBe(true);
  });

  it("blocks operations (not owner)", () => {
    expect(
      evaluateOutsidePaymentEligibility({
        isOwner: false,
        visit: visit(),
        pricing: pricing(),
        payment: null,
        booking,
      }).reason
    ).toBe("not_owner");
  });

  it("blocks prepaid and recurring", () => {
    expect(
      evaluateOutsidePaymentEligibility({
        isOwner: true,
        visit: visit({ prepaidPackageId: "pkg-1" }),
        pricing: pricing(),
        payment: null,
        booking,
      }).reason
    ).toBe("prepaid");
    expect(
      evaluateOutsidePaymentEligibility({
        isOwner: true,
        visit: visit({ recurringScheduleId: "rec-1" }),
        pricing: pricing(),
        payment: null,
        booking,
      }).reason
    ).toBe("recurring");
  });

  it("blocks already paid and stripe in flight", () => {
    const paid = {
      status: "paid",
      stripePaymentIntentId: null,
      tipConfirmedAt: new Date(),
      taxSource: "manual",
      paymentMethodType: "zelle",
    } as ServiceVisitPaymentRow;
    expect(
      evaluateOutsidePaymentEligibility({
        isOwner: true,
        visit: visit({ status: "completed", completedAt: new Date() }),
        pricing: pricing({ paymentStatus: "paid" }),
        payment: paid,
        booking,
      }).reason
    ).toBe("already_settled");

    const processing = {
      status: "processing",
      stripePaymentIntentId: "pi_123",
      tipConfirmedAt: new Date(),
      taxSource: null,
      paymentMethodType: "stripe_card",
    } as ServiceVisitPaymentRow;
    expect(
      evaluateOutsidePaymentEligibility({
        isOwner: true,
        visit: visit({ status: "completed", completedAt: new Date() }),
        pricing: pricing(),
        payment: processing,
        booking,
      }).reason
    ).toBe("stripe_in_flight");
  });

  it("blocks payment_failed, tip_confirmed, referral credit, and cancelled booking", () => {
    expect(
      evaluateOutsidePaymentEligibility({
        isOwner: true,
        visit: visit({ status: "completed", completedAt: new Date() }),
        pricing: pricing(),
        payment: {
          status: "payment_failed",
          stripePaymentIntentId: "pi_dead",
          tipConfirmedAt: new Date(),
          taxSource: null,
          paymentMethodType: "stripe_card",
          referralCreditAmount: 0,
        } as ServiceVisitPaymentRow,
        booking,
      }).reason
    ).toBe("payment_failed");

    expect(
      evaluateOutsidePaymentEligibility({
        isOwner: true,
        visit: visit({ status: "completed", completedAt: new Date() }),
        pricing: pricing(),
        payment: {
          status: "created",
          stripePaymentIntentId: null,
          tipConfirmedAt: new Date(),
          taxSource: null,
          paymentMethodType: null,
          referralCreditAmount: 0,
        } as ServiceVisitPaymentRow,
        booking,
      }).reason
    ).toBe("tip_confirmed");

    expect(
      evaluateOutsidePaymentEligibility({
        isOwner: true,
        visit: visit(),
        pricing: pricing(),
        payment: {
          status: "created",
          stripePaymentIntentId: null,
          tipConfirmedAt: null,
          taxSource: null,
          paymentMethodType: null,
          referralCreditAmount: 25,
        } as ServiceVisitPaymentRow,
        booking,
      }).reason
    ).toBe("referral_credit");

    expect(
      evaluateOutsidePaymentEligibility({
        isOwner: true,
        visit: visit(),
        pricing: pricing(),
        payment: null,
        booking,
        hasUnresolvedReferralRedemption: true,
      }).reason
    ).toBe("referral_credit");

    expect(
      evaluateOutsidePaymentEligibility({
        isOwner: true,
        visit: visit(),
        pricing: pricing(),
        payment: {
          status: "created",
          stripePaymentIntentId: null,
          tipConfirmedAt: null,
          taxSource: null,
          paymentMethodType: null,
          referralCreditAmount: 0,
        } as ServiceVisitPaymentRow,
        booking,
        hasUnresolvedReferralRedemption: true,
      }).reason
    ).toBe("referral_credit");

    expect(
      evaluateOutsidePaymentEligibility({
        isOwner: true,
        visit: visit(),
        pricing: pricing(),
        payment: null,
        booking: { ...booking, status: "cancelled" },
      }).reason
    ).toBe("booking_cancelled");
  });

  it("uses frozen booking when pricing is missing", () => {
    const result = evaluateOutsidePaymentEligibility({
      isOwner: true,
      visit: visit({ status: "work_finished", workFinishedAt: new Date() }),
      pricing: null,
      payment: null,
      booking,
    });
    expect(result.eligible).toBe(true);
    expect(result.source).toBe("frozen_booking");
    expect(result.serviceAmount).toBe(435);
  });
});
