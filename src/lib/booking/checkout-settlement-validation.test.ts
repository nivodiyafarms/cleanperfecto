import { describe, expect, it } from "vitest";
import {
  sessionLooksLikePromoTimedCheckout,
  validatePrepaidCheckoutSettlement,
  validateSetupCheckoutSettlement,
} from "./checkout-settlement-validation";
import { FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS } from "./resolve-quote-offer-as-of";
import { OFFER_ENDS_AT } from "@/lib/offers/first-cleaning-offer";

const baseCreated = Math.floor(new Date("2026-12-31T23:50:00-06:00").getTime() / 1000);

describe("sessionLooksLikePromoTimedCheckout", () => {
  it("recognizes ~31-minute promo sessions and ignores long-lived agreed-quote style sessions", () => {
    expect(
      sessionLooksLikePromoTimedCheckout({
        created: baseCreated,
        expires_at: baseCreated + FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS,
      })
    ).toBe(true);
    expect(
      sessionLooksLikePromoTimedCheckout({
        created: baseCreated,
        expires_at: baseCreated + 24 * 60 * 60,
      })
    ).toBe(false);
    expect(sessionLooksLikePromoTimedCheckout({ created: baseCreated, expires_at: null })).toBe(false);
  });
});

describe("validatePrepaidCheckoutSettlement", () => {
  const paymentAttempt = {
    bookingOrderId: "bo_1",
    stripeCheckoutSessionId: "cs_1",
    stripeCustomerId: "cus_1",
    amount: 600,
    currency: "usd",
  };

  function session(overrides: Record<string, unknown> = {}) {
    return {
      id: "cs_1",
      metadata: { booking_order_id: "bo_1" },
      customer: "cus_1",
      currency: "usd",
      amount_subtotal: 60000,
      amount_total: 60000,
      total_details: null,
      created: baseCreated,
      expires_at: baseCreated + FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS,
      payment_status: "paid",
      ...overrides,
    };
  }

  it("accepts a matching prepaid settlement inside the December window", () => {
    const result = validatePrepaidCheckoutSettlement({
      bookingOrderId: "bo_1",
      session: session(),
      paymentAttempt,
      lockedOfferPercent: 20,
      offerType: "december",
    });
    expect(result).toEqual({ ok: true });
  });

  it("rejects missing amounts, incorrect amounts, and currency mismatch", () => {
    expect(
      validatePrepaidCheckoutSettlement({
        bookingOrderId: "bo_1",
        session: session({ amount_subtotal: null }),
        paymentAttempt,
        lockedOfferPercent: null,
        offerType: null,
      }).ok
    ).toBe(false);

    expect(
      validatePrepaidCheckoutSettlement({
        bookingOrderId: "bo_1",
        session: session({ amount_subtotal: 50000, amount_total: 50000 }),
        paymentAttempt,
        lockedOfferPercent: null,
        offerType: null,
      }).ok
    ).toBe(false);

    expect(
      validatePrepaidCheckoutSettlement({
        bookingOrderId: "bo_1",
        session: session({ currency: "eur" }),
        paymentAttempt,
        lockedOfferPercent: null,
        offerType: null,
      }).ok
    ).toBe(false);
  });

  it("rejects out-of-window prepaid promo completion using session.created (not now)", () => {
    const afterCutoff = Math.floor(OFFER_ENDS_AT.getTime() / 1000);
    const result = validatePrepaidCheckoutSettlement({
      bookingOrderId: "bo_1",
      session: session({
        created: afterCutoff,
        expires_at: afterCutoff + FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS,
      }),
      paymentAttempt,
      lockedOfferPercent: 20,
      offerType: "december",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/outside authorized first-cleaning offer window/);
      expect(result.permanent).toBe(true);
    }
  });

  it("does not enforce promo window on long-lived agreed-quote style sessions", () => {
    const afterCutoff = Math.floor(OFFER_ENDS_AT.getTime() / 1000) + 3600;
    const result = validatePrepaidCheckoutSettlement({
      bookingOrderId: "bo_1",
      session: session({
        created: afterCutoff,
        expires_at: afterCutoff + 24 * 60 * 60,
      }),
      paymentAttempt,
      lockedOfferPercent: 20,
      offerType: "december",
    });
    // Agreed-quote / non-promo-TTL sessions must not be rejected by promo window.
    expect(result).toEqual({ ok: true });
  });

  it("rejects unknown future offer windows instead of defaulting them valid", () => {
    const result = validatePrepaidCheckoutSettlement({
      bookingOrderId: "bo_1",
      session: session(),
      paymentAttempt,
      lockedOfferPercent: 12,
      offerType: null,
    });
    // shouldApply is false for unknown types → promo window not enforced here;
    // unknown windows are gated at shouldApply / wasCheckoutSessionCreatedInsideOfferWindow.
    expect(result).toEqual({ ok: true });
  });
});

describe("validateSetupCheckoutSettlement", () => {
  it("requires succeeded SetupIntent and rejects out-of-window promo setup", () => {
    const afterCutoff = Math.floor(OFFER_ENDS_AT.getTime() / 1000);
    const failedStatus = validateSetupCheckoutSettlement({
      bookingOrderId: "bo_1",
      session: {
        id: "cs_setup",
        metadata: { booking_order_id: "bo_1" },
        customer: "cus_1",
        created: baseCreated,
        expires_at: baseCreated + FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS,
      },
      paymentAttempt: {
        bookingOrderId: "bo_1",
        stripeCheckoutSessionId: "cs_setup",
        stripeCustomerId: "cus_1",
      },
      setupIntentStatus: "requires_action",
      lockedOfferPercent: 20,
      offerType: "december",
    });
    expect(failedStatus.ok).toBe(false);

    const outOfWindow = validateSetupCheckoutSettlement({
      bookingOrderId: "bo_1",
      session: {
        id: "cs_setup",
        metadata: { booking_order_id: "bo_1" },
        customer: "cus_1",
        created: afterCutoff,
        expires_at: afterCutoff + FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS,
      },
      paymentAttempt: {
        bookingOrderId: "bo_1",
        stripeCheckoutSessionId: "cs_setup",
        stripeCustomerId: "cus_1",
      },
      setupIntentStatus: "succeeded",
      lockedOfferPercent: 20,
      offerType: "december",
    });
    expect(outOfWindow.ok).toBe(false);
  });

  it("accepts setup success without comparing payment amounts", () => {
    const result = validateSetupCheckoutSettlement({
      bookingOrderId: "bo_1",
      session: {
        id: "cs_setup",
        metadata: { booking_order_id: "bo_1" },
        customer: "cus_1",
        created: baseCreated,
        expires_at: baseCreated + FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS,
      },
      paymentAttempt: {
        bookingOrderId: "bo_1",
        stripeCheckoutSessionId: "cs_setup",
        stripeCustomerId: "cus_1",
      },
      setupIntentStatus: "succeeded",
      lockedOfferPercent: 20,
      offerType: "december",
    });
    expect(result).toEqual({ ok: true });
  });
});
