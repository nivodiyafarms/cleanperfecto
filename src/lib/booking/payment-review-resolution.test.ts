import { describe, expect, it } from "vitest";
import { isUnresolvedPaymentReview } from "./payment-review";
import { createFakeBookingRepository } from "./test-support/fake-booking-repository";

const ADMIN = "11111111-1111-1111-1111-111111111111";

function heldPayment() {
  const booking = createFakeBookingRepository({
    quotes: {
      q1: {
        id: "q1",
        customerId: "c1",
        estimateType: "instant_range",
        cleaningType: "standard",
        pricingSnapshot: null,
        createdAt: "2026-01-01T00:00:00Z",
        emailNormalized: null,
        phoneNormalized: null,
        serviceAddressIdentity: null,
        serviceAddressLine1: null,
        serviceAddressLine2: null,
        serviceCity: null,
        serviceState: null,
      },
    },
    customers: {
      c1: {
        id: "c1",
        name: "Jamie",
        email: "j@example.com",
        phone: null,
        stripeCustomerId: "cus_1",
        stripeDefaultPaymentMethodId: null,
        stripePaymentMethodBrand: null,
        stripePaymentMethodLast4: null,
      },
    },
  });
  return booking;
}

describe("payment review resolution", () => {
  it("releases the quote hold after a verified full refund without fulfilling", async () => {
    const { repo, state } = heldPayment();
    const order = await repo.insertBookingOrder({
      customerId: "c1",
      quoteRequestId: "q1",
      clientRequestId: "req-1",
      bookingType: "prepaid_package",
      cleaningType: "standard",
      frequency: "weekly",
      visitCount: 6,
      paymentAuthorizationAcceptedAt: null,
      pricingVersion: "v1",
      pricingSnapshot: { input: {} as never, result: {} as never },
      calculatedTotal: 500,
      displayRangeLower: null,
      displayRangeUpper: null,
      prepaidPackageTotal: 500,
      effectivePricePerVisit: 83.33,
      hasStartingAtPricing: false,
      manualReviewReasons: [],
      selectedAddOnIds: [],
      serviceAddressLine1: null,
      serviceAddressLine2: null,
      serviceCity: null,
      serviceState: null,
      serviceAddressIdentity: null,
      requestedDate: null,
      requestedTimeWindow: null,
      requestedStartTime: null,
      cancellationPolicyVersion: null,
    });
    const reserved = await repo.reservePaymentAttempt({
      bookingOrderId: order.id,
      mode: "payment",
      stripeCustomerId: "cus_1",
      amount: 500,
      paymentMethodType: "card",
      packageSubtotalBeforeAchIncentive: null,
      achSavingsAmount: null,
      reservation: { idempotencyKey: "k1", params: { expires_at: 1 } },
    });
    expect(reserved.reserved).toBe(true);
    if (!reserved.reserved) return;
    await repo.attachCheckoutSession(reserved.attempt.id, "cs_1");
    await repo.holdPaymentAttemptForReview(
      reserved.attempt.id,
      {
        requiredAt: "2026-12-30T00:00:00Z",
        reasonCode: "amount_mismatch",
        receivedAmount: 400,
        receivedSubtotal: 400,
        receivedTax: null,
        receivedCurrency: "usd",
        receivedAt: "2026-12-30T00:00:00Z",
        receivedStripeCustomerId: "cus_1",
      },
      { stripePaymentIntentId: "pi_1" }
    );

    expect((await repo.listPaymentReviewsForQuote("q1")).length).toBe(1);
    expect(
      await repo.reservePaymentAttempt({
        bookingOrderId: order.id,
        mode: "payment",
        stripeCustomerId: "cus_1",
        amount: 500,
        paymentMethodType: "card",
        packageSubtotalBeforeAchIncentive: null,
        achSavingsAmount: null,
        reservation: { idempotencyKey: "k2", params: { expires_at: 1 } },
      })
    ).toEqual({ reserved: false, reason: "review_required" });

    // Partial / mismatched refund amount must not release.
    await expect(
      repo.resolvePaymentAttemptReview({
        paymentAttemptId: reserved.attempt.id,
        resolutionType: "payment_refunded",
        reason: "partial",
        resolvedByAdminUserId: ADMIN,
        stripePaymentIntentId: "pi_1",
        stripeRefundId: "re_partial",
        verifiedAmount: 100,
        verifiedCurrency: "usd",
      })
    ).rejects.toThrow(/PAYMENT_REVIEW_RESOLUTION_INVALID/);

    const { resolutionId } = await repo.resolvePaymentAttemptReview({
      paymentAttemptId: reserved.attempt.id,
      resolutionType: "payment_refunded",
      reason: "Customer refunded in full after Stripe succeeded",
      resolvedByAdminUserId: ADMIN,
      stripePaymentIntentId: "pi_1",
      stripeRefundId: "re_full",
      verifiedAmount: 400,
      verifiedCurrency: "usd",
    });
    expect(resolutionId).toBeTruthy();

    const attempt = state.paymentAttemptsById.get(reserved.attempt.id)!;
    expect(isUnresolvedPaymentReview(attempt)).toBe(false);
    expect(attempt.status).toBe("canceled");
    expect(attempt.review?.reasonCode).toBe("amount_mismatch");
    expect(await repo.listPaymentReviewsForQuote("q1")).toEqual([]);

    // Sibling booking from the same quote may reserve again after release.
    const sibling = await repo.insertBookingOrder({
      customerId: "c1",
      quoteRequestId: "q1",
      clientRequestId: "req-2",
      bookingType: "prepaid_package",
      cleaningType: "standard",
      frequency: "weekly",
      visitCount: 6,
      paymentAuthorizationAcceptedAt: null,
      pricingVersion: "v1",
      pricingSnapshot: { input: {} as never, result: {} as never },
      calculatedTotal: 500,
      displayRangeLower: null,
      displayRangeUpper: null,
      prepaidPackageTotal: 500,
      effectivePricePerVisit: 83.33,
      hasStartingAtPricing: false,
      manualReviewReasons: [],
      selectedAddOnIds: [],
      serviceAddressLine1: null,
      serviceAddressLine2: null,
      serviceCity: null,
      serviceState: null,
      serviceAddressIdentity: null,
      requestedDate: null,
      requestedTimeWindow: null,
      requestedStartTime: null,
      cancellationPolicyVersion: null,
    });
    const retry = await repo.reservePaymentAttempt({
      bookingOrderId: sibling.id,
      mode: "payment",
      stripeCustomerId: "cus_1",
      amount: 500,
      paymentMethodType: "card",
      packageSubtotalBeforeAchIncentive: null,
      achSavingsAmount: null,
      reservation: { idempotencyKey: "k3", params: { expires_at: 1 } },
    });
    expect(retry.reserved).toBe(true);
  });

  it("rejects a second concurrent-style resolution on the same attempt", async () => {
    const { repo } = heldPayment();
    const order = await repo.insertBookingOrder({
      customerId: "c1",
      quoteRequestId: "q1",
      clientRequestId: "req-setup",
      bookingType: "normal",
      cleaningType: "standard",
      frequency: "one_time",
      visitCount: 1,
      paymentAuthorizationAcceptedAt: "2026-12-30T00:00:00Z",
      pricingVersion: "v1",
      pricingSnapshot: { input: {} as never, result: {} as never },
      calculatedTotal: 150,
      displayRangeLower: 150,
      displayRangeUpper: 170,
      prepaidPackageTotal: null,
      effectivePricePerVisit: null,
      hasStartingAtPricing: false,
      manualReviewReasons: [],
      selectedAddOnIds: [],
      serviceAddressLine1: null,
      serviceAddressLine2: null,
      serviceCity: null,
      serviceState: null,
      serviceAddressIdentity: null,
      requestedDate: null,
      requestedTimeWindow: null,
      requestedStartTime: null,
      cancellationPolicyVersion: "v1",
    });
    const reserved = await repo.reservePaymentAttempt({
      bookingOrderId: order.id,
      mode: "setup",
      stripeCustomerId: "cus_1",
      amount: null,
      paymentMethodType: null,
      packageSubtotalBeforeAchIncentive: null,
      achSavingsAmount: null,
      reservation: { idempotencyKey: "ks", params: { expires_at: 1 } },
    });
    if (!reserved.reserved) throw new Error("expected reservation");
    await repo.holdPaymentAttemptForReview(
      reserved.attempt.id,
      {
        requiredAt: "2026-12-30T00:00:00Z",
        reasonCode: "customer_mismatch",
        receivedAmount: null,
        receivedSubtotal: null,
        receivedTax: null,
        receivedCurrency: null,
        receivedAt: "2026-12-30T00:00:00Z",
        receivedStripeCustomerId: "cus_other",
      },
      { stripeSetupIntentId: "seti_1" }
    );
    await repo.resolvePaymentAttemptReview({
      paymentAttemptId: reserved.attempt.id,
      resolutionType: "setup_discarded",
      reason: "No funds collected",
      resolvedByAdminUserId: ADMIN,
      stripeSetupIntentId: "seti_1",
    });
    await expect(
      repo.resolvePaymentAttemptReview({
        paymentAttemptId: reserved.attempt.id,
        resolutionType: "setup_discarded",
        reason: "retry",
        resolvedByAdminUserId: ADMIN,
        stripeSetupIntentId: "seti_1",
      })
    ).rejects.toThrow(/PAYMENT_REVIEW_RESOLUTION_INVALID/);
  });
});
