import { describe, expect, it } from "vitest";
import {
  assertOnlineCollectionNotBlockedByOutsideSettlement,
  assertVisitNotAlreadySettled,
  getSettlementBlockReason,
  isOutsideSettlement,
} from "./settlement-guard";
import { InvalidVisitStateError } from "@/lib/scheduling/errors";

describe("settlement-guard", () => {
  it("blocks paid / refunded / processing", () => {
    expect(
      getSettlementBlockReason({
        visit: { id: "v", status: "completed" },
        pricing: { paymentStatus: "awaiting_payment", priceStatus: "confirmed" },
        payment: { status: "paid", stripePaymentIntentId: null, tipConfirmedAt: new Date(), taxSource: "manual", paymentMethodType: "zelle" },
      })
    ).toBe("already_paid");

    expect(
      getSettlementBlockReason({
        visit: { id: "v", status: "completed" },
        pricing: { paymentStatus: "awaiting_payment", priceStatus: "confirmed" },
        payment: { status: "processing", stripePaymentIntentId: "pi_1", tipConfirmedAt: new Date(), taxSource: null, paymentMethodType: "stripe_card" },
      })
    ).toBe("processing");
  });

  it("refuses when Stripe status cannot be determined safely", () => {
    expect(
      getSettlementBlockReason({
        visit: { id: "v", status: "completed" },
        pricing: { paymentStatus: "awaiting_payment", priceStatus: "confirmed" },
        payment: { status: "created", stripePaymentIntentId: "pi_1", tipConfirmedAt: null, taxSource: null, paymentMethodType: "stripe_card" },
        stripeIntentStatus: { known: false },
      })
    ).toBe("stripe_status_unknown");
  });

  it("assertVisitNotAlreadySettled throws InvalidVisitStateError", () => {
    expect(() =>
      assertVisitNotAlreadySettled({
        visit: { id: "v", status: "completed" },
        pricing: { paymentStatus: "paid", priceStatus: "confirmed" },
        payment: { status: "paid", stripePaymentIntentId: null, tipConfirmedAt: new Date(), taxSource: "manual", paymentMethodType: "cash" },
      })
    ).toThrow(InvalidVisitStateError);
  });

  it("isOutsideSettlement detects manual paid rows", () => {
    expect(isOutsideSettlement({ status: "paid", taxSource: "manual" })).toBe(true);
    expect(isOutsideSettlement({ status: "paid", taxSource: "stripe_tax" })).toBe(false);
  });

  it("assertOnlineCollectionNotBlockedByOutsideSettlement refuses outside-paid visits", () => {
    expect(() =>
      assertOnlineCollectionNotBlockedByOutsideSettlement({
        pricing: { paymentStatus: "paid", priceStatus: "confirmed" },
        payment: {
          status: "paid",
          stripePaymentIntentId: null,
          tipConfirmedAt: new Date(),
          taxSource: "manual",
          paymentMethodType: "zelle",
        },
      })
    ).toThrow(/already been settled through another method/);
  });
});
