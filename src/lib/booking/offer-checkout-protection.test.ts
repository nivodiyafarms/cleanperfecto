import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { getOrCreateCheckoutSessionUrl } from "./create-checkout-attempt";
import {
  CHECKOUT_EXPIRED_REFRESH_MESSAGE,
  CheckoutExpiredRefreshError,
  FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS,
  decemberOfferCheckoutExpiresAtUnix,
  firstCleaningOfferCheckoutExpiresAtUnix,
  sessionMatchesAuthorizedAmount,
  shouldApplyFirstCleaningOfferCheckoutExpiry,
  wasCheckoutSessionCreatedInsideOfferWindow,
} from "./resolve-quote-offer-as-of";
import {
  NEW_YEAR_OFFER_ENDS_AT,
  NEW_YEAR_OFFER_STARTS_AT,
  OFFER_ENDS_AT,
  OFFER_SWITCH_AT,
} from "@/lib/offers/first-cleaning-offer";
import { createFakeBookingRepository } from "./test-support/fake-booking-repository";
import type { NewBookingOrderRow } from "./types";

function minimalBookingOrderInput(): NewBookingOrderRow {
  return {
    customerId: "customer_1",
    quoteRequestId: "quote_1",
    clientRequestId: `client_req_${Math.random()}`,
    bookingType: "normal",
    cleaningType: "standard",
    frequency: "one_time",
    visitCount: 1,
    paymentAuthorizationAcceptedAt: new Date().toISOString(),
    pricingVersion: "test-version",
    pricingSnapshot: { input: {} as never, result: {} as never },
    calculatedTotal: 100,
    displayRangeLower: 100,
    displayRangeUpper: 110,
    prepaidPackageTotal: null,
    effectivePricePerVisit: null,
    hasStartingAtPricing: false,
    manualReviewReasons: [],
    selectedAddOnIds: [],
    serviceAddressLine1: "123 Main St",
    serviceAddressLine2: null,
    serviceCity: "Frisco",
    serviceState: "TX",
    serviceAddressIdentity: "75056|123 main st|",
    requestedDate: "2026-10-01",
    requestedTimeWindow: "morning",
    requestedStartTime: "09:00",
    cancellationPolicyVersion: "2026-08-19",
  };
}

function fakeStripeSession(overrides: Partial<Stripe.Checkout.Session> & { id: string; status: string }): Stripe {
  return {
    checkout: {
      sessions: {
        retrieve: vi.fn(async () => ({
          url: `https://checkout.stripe.com/${overrides.id}`,
          amount_subtotal: null,
          expires_at: Math.floor(Date.now() / 1000) + 1800,
          ...overrides,
        })),
      },
    },
  } as unknown as Stripe;
}

describe("shouldApplyFirstCleaningOfferCheckoutExpiry", () => {
  it("applies to active 15% New Year and 20% December offers", () => {
    expect(shouldApplyFirstCleaningOfferCheckoutExpiry(15, "newyear")).toBe(true);
    expect(shouldApplyFirstCleaningOfferCheckoutExpiry(20, "december")).toBe(true);
  });

  it("does not apply to historical launch/standard or non-promo quotes", () => {
    expect(shouldApplyFirstCleaningOfferCheckoutExpiry(30, "launch")).toBe(false);
    expect(shouldApplyFirstCleaningOfferCheckoutExpiry(25, "standard")).toBe(false);
    expect(shouldApplyFirstCleaningOfferCheckoutExpiry(null, null)).toBe(false);
  });

  it("applies to future offer types that carry a discount percent", () => {
    expect(shouldApplyFirstCleaningOfferCheckoutExpiry(10, "newyear")).toBe(true);
    // Unknown future type name still gets protection when a percent is locked.
    expect(shouldApplyFirstCleaningOfferCheckoutExpiry(12, "newyear")).toBe(true);
  });
});

describe("firstCleaningOfferCheckoutExpiresAtUnix", () => {
  it("is always creation + 30 minutes (Stripe minimum)", () => {
    const created = new Date("2027-01-15T12:00:00-06:00");
    expect(firstCleaningOfferCheckoutExpiresAtUnix(created)).toBe(
      Math.floor(created.getTime() / 1000) + FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS
    );
  });

  it("checkout started immediately before the December cutoff still gets +30 minutes", () => {
    const justBefore = new Date(OFFER_ENDS_AT.getTime() - 60_000);
    const expires = firstCleaningOfferCheckoutExpiresAtUnix(justBefore);
    expect(expires).toBe(Math.floor(justBefore.getTime() / 1000) + 1800);
    // Completion within those 30 minutes is after the calendar cutoff — by design.
    expect(expires * 1000).toBeGreaterThan(OFFER_ENDS_AT.getTime());
  });

  it("keeps decemberOfferCheckoutExpiresAtUnix null after cutoff", () => {
    expect(decemberOfferCheckoutExpiresAtUnix(new Date(OFFER_ENDS_AT.getTime()))).toBeNull();
  });
});

describe("wasCheckoutSessionCreatedInsideOfferWindow", () => {
  it("honors a December session created before the cutoff even when checked later", () => {
    const created = new Date("2026-12-31T23:50:00-06:00");
    expect(wasCheckoutSessionCreatedInsideOfferWindow(created, 20, "december")).toBe(true);
    // Simulates a webhook arriving days later — still uses session.created.
    expect(wasCheckoutSessionCreatedInsideOfferWindow(created, 20, "december")).toBe(true);
  });

  it("rejects a December session whose creation was after the cutoff", () => {
    expect(wasCheckoutSessionCreatedInsideOfferWindow(new Date(OFFER_ENDS_AT.getTime()), 20, "december")).toBe(
      false
    );
  });

  it("honors a New Year 15% session while the offer is active", () => {
    const created = new Date(NEW_YEAR_OFFER_STARTS_AT.getTime() + 60_000);
    expect(wasCheckoutSessionCreatedInsideOfferWindow(created, 15, "newyear")).toBe(true);
  });

  it("uses session creation (not webhook arrival) when the New Year offer is later turned off", () => {
    const createdDuringOffer = new Date("2027-02-01T12:00:00-06:00");
    const offerEndedAt = new Date("2027-03-01T06:00:00.000Z");
    expect(
      wasCheckoutSessionCreatedInsideOfferWindow(createdDuringOffer, 15, "newyear", {
        newYearEndsAt: offerEndedAt,
      })
    ).toBe(true);
    // A session created after the offer ended would fail — but late webhooks
    // for the earlier session still pass because they pass session.created.
    expect(
      wasCheckoutSessionCreatedInsideOfferWindow(new Date(offerEndedAt.getTime() + 60_000), 15, "newyear", {
        newYearEndsAt: offerEndedAt,
      })
    ).toBe(false);
  });

  it("does not gate non-promotional / historical sessions", () => {
    expect(wasCheckoutSessionCreatedInsideOfferWindow(new Date(), 25, "standard")).toBe(true);
    expect(wasCheckoutSessionCreatedInsideOfferWindow(new Date(), null, null)).toBe(true);
  });

  it("December window requires creation at/after OFFER_SWITCH_AT", () => {
    expect(
      wasCheckoutSessionCreatedInsideOfferWindow(new Date(OFFER_SWITCH_AT.getTime() - 1), 20, "december")
    ).toBe(false);
    expect(wasCheckoutSessionCreatedInsideOfferWindow(OFFER_SWITCH_AT, 20, "december")).toBe(true);
  });
});

describe("sessionMatchesAuthorizedAmount", () => {
  it("accepts matching authorized dollars and Stripe subtotal cents", () => {
    expect(sessionMatchesAuthorizedAmount(600, 60000)).toBe(true);
    expect(sessionMatchesAuthorizedAmount(99.99, 9999)).toBe(true);
  });

  it("rejects a mismatched amount", () => {
    expect(sessionMatchesAuthorizedAmount(600, 50000)).toBe(false);
  });

  it("treats missing either side as no detected mismatch", () => {
    expect(sessionMatchesAuthorizedAmount(null, 60000)).toBe(true);
    expect(sessionMatchesAuthorizedAmount(600, null)).toBe(true);
  });
});

describe("getOrCreateCheckoutSessionUrl — offer checkout protection", () => {
  it("reuses an open 15% promo session without re-running assertStillBookable", async () => {
    const { repo } = createFakeBookingRepository();
    const bookingOrder = await repo.insertBookingOrder(minimalBookingOrderInput());
    await repo.insertPaymentAttempt({
      bookingOrderId: bookingOrder.id,
      mode: "setup",
      stripeCheckoutSessionId: "cs_open_15",
      stripeCustomerId: "cus_1",
      amount: null,
      paymentMethodType: null,
      packageSubtotalBeforeAchIncentive: null,
      achSavingsAmount: null,
    });

    const stripe = fakeStripeSession({ id: "cs_open_15", status: "open" });
    const createSession = vi.fn();
    const assertStillBookable = vi.fn(() => {
      throw new Error("offer ended");
    });

    const url = await getOrCreateCheckoutSessionUrl({
      repo,
      stripe,
      bookingOrderId: bookingOrder.id,
      mode: "setup",
      stripeCustomerId: "cus_1",
      amount: null,
      createSession,
      assertStillBookable,
    });

    expect(url).toBe("https://checkout.stripe.com/cs_open_15");
    expect(assertStillBookable).not.toHaveBeenCalled();
    expect(createSession).not.toHaveBeenCalled();
  });

  it("never reuses an expired session; surfaces clear refresh copy when offer is no longer bookable", async () => {
    const { repo } = createFakeBookingRepository();
    const bookingOrder = await repo.insertBookingOrder(minimalBookingOrderInput());
    await repo.insertPaymentAttempt({
      bookingOrderId: bookingOrder.id,
      mode: "setup",
      stripeCheckoutSessionId: "cs_expired",
      stripeCustomerId: "cus_1",
      amount: null,
      paymentMethodType: null,
      packageSubtotalBeforeAchIncentive: null,
      achSavingsAmount: null,
    });

    const stripe = fakeStripeSession({ id: "cs_expired", status: "expired" });
    const createSession = vi.fn();

    await expect(
      getOrCreateCheckoutSessionUrl({
        repo,
        stripe,
        bookingOrderId: bookingOrder.id,
        mode: "setup",
        stripeCustomerId: "cus_1",
        amount: null,
        createSession,
        assertStillBookable: () => {
          throw new Error("offer ended");
        },
      })
    ).rejects.toBeInstanceOf(CheckoutExpiredRefreshError);

    expect(createSession).not.toHaveBeenCalled();
  });

  it("CheckoutExpiredRefreshError carries the customer-facing recovery message", () => {
    const error = new CheckoutExpiredRefreshError();
    expect(error.message).toBe(CHECKOUT_EXPIRED_REFRESH_MESSAGE);
    expect(error.message).toBe("Your checkout has expired. Please refresh your quote to see current pricing.");
  });

  it("creates a new session after expiry when the offer is still bookable (does not extend the old expires_at)", async () => {
    const { repo, state } = createFakeBookingRepository();
    const bookingOrder = await repo.insertBookingOrder(minimalBookingOrderInput());
    await repo.insertPaymentAttempt({
      bookingOrderId: bookingOrder.id,
      mode: "payment",
      stripeCheckoutSessionId: "cs_old",
      stripeCustomerId: "cus_1",
      amount: 500,
      paymentMethodType: "card",
      packageSubtotalBeforeAchIncentive: null,
      achSavingsAmount: null,
    });

    const stripe = fakeStripeSession({ id: "cs_old", status: "expired", amount_subtotal: 50000 });
    const createSession = vi.fn(async () => {
      const created = Math.floor(Date.now() / 1000);
      return {
        id: "cs_retry",
        url: "https://checkout.stripe.com/cs_retry",
        expires_at: created + 1800,
      } as Stripe.Checkout.Session;
    });

    const url = await getOrCreateCheckoutSessionUrl({
      repo,
      stripe,
      bookingOrderId: bookingOrder.id,
      mode: "payment",
      stripeCustomerId: "cus_1",
      amount: 500,
      createSession,
      assertStillBookable: () => undefined,
    });

    expect(url).toBe("https://checkout.stripe.com/cs_retry");
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(state.paymentAttemptsById.size).toBe(2);
  });

  it("never reuses an open legacy session whose amount no longer matches the authorized amount", async () => {
    const { repo } = createFakeBookingRepository();
    const bookingOrder = await repo.insertBookingOrder(minimalBookingOrderInput());
    await repo.insertPaymentAttempt({
      bookingOrderId: bookingOrder.id,
      mode: "payment",
      stripeCheckoutSessionId: "cs_mismatch",
      stripeCustomerId: "cus_1",
      amount: 600,
      paymentMethodType: "card",
      packageSubtotalBeforeAchIncentive: null,
      achSavingsAmount: null,
    });

    // Open legacy-shaped session (no expires_at) but wrong subtotal.
    const stripe = {
      checkout: {
        sessions: {
          retrieve: vi.fn(async () => ({
            id: "cs_mismatch",
            status: "open",
            url: "https://checkout.stripe.com/cs_mismatch",
            amount_subtotal: 50000,
            expires_at: null,
          })),
        },
      },
    } as unknown as Stripe;

    const createSession = vi.fn(async () => ({
      id: "cs_fresh",
      url: "https://checkout.stripe.com/cs_fresh",
    }) as Stripe.Checkout.Session);

    const url = await getOrCreateCheckoutSessionUrl({
      repo,
      stripe,
      bookingOrderId: bookingOrder.id,
      mode: "payment",
      stripeCustomerId: "cus_1",
      amount: 600,
      createSession,
    });

    expect(url).toBe("https://checkout.stripe.com/cs_fresh");
    expect(createSession).toHaveBeenCalledTimes(1);
  });

  it("reuses an existing open legacy 24-hour-style session (no promo expires_at) unchanged", async () => {
    const { repo } = createFakeBookingRepository();
    const bookingOrder = await repo.insertBookingOrder(minimalBookingOrderInput());
    await repo.insertPaymentAttempt({
      bookingOrderId: bookingOrder.id,
      mode: "setup",
      stripeCheckoutSessionId: "cs_legacy",
      stripeCustomerId: "cus_1",
      amount: null,
      paymentMethodType: null,
      packageSubtotalBeforeAchIncentive: null,
      achSavingsAmount: null,
    });

    const stripe = {
      checkout: {
        sessions: {
          retrieve: vi.fn(async () => ({
            id: "cs_legacy",
            status: "open",
            url: "https://checkout.stripe.com/cs_legacy",
            // Legacy sessions may omit expires_at or use Stripe's default ~24h.
            expires_at: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
            amount_subtotal: null,
          })),
        },
      },
    } as unknown as Stripe;

    const createSession = vi.fn();
    const url = await getOrCreateCheckoutSessionUrl({
      repo,
      stripe,
      bookingOrderId: bookingOrder.id,
      mode: "setup",
      stripeCustomerId: "cus_1",
      amount: null,
      createSession,
    });

    expect(url).toBe("https://checkout.stripe.com/cs_legacy");
    expect(createSession).not.toHaveBeenCalled();
  });

  it("does not change offer dates or end the New Year offer", () => {
    expect(NEW_YEAR_OFFER_ENDS_AT).toBeNull();
    expect(OFFER_ENDS_AT.toISOString()).toBe("2027-01-01T06:00:00.000Z");
    expect(NEW_YEAR_OFFER_STARTS_AT.getTime()).toBe(OFFER_ENDS_AT.getTime());
  });

  it("does not apply promo expiry to cardless booking, optional add-card, or Final Total payment links", () => {
    const normal = readFileSync("src/lib/booking/create-normal-booking-checkout.ts", "utf8");
    expect(normal).toContain('raw.paymentPath === "pay_after_service"');
    expect(normal).toContain("shouldApplyFirstCleaningOfferCheckoutExpiry");
    // Cardless path sets a relative booking URL — never a Stripe session with expires_at.
    expect(normal).toContain("`/booking/${bookingOrder.id}`");

    const addCard = readFileSync("src/app/booking/[bookingOrderId]/add-card/route.ts", "utf8");
    expect(addCard).not.toContain("expires_at");
    expect(addCard).not.toContain("firstCleaningOfferCheckoutExpiresAtUnix");

    const visitPay = readFileSync("src/lib/payments/visit-payment-gateway.ts", "utf8");
    expect(visitPay).not.toContain("firstCleaningOfferCheckoutExpiresAtUnix");
    expect(visitPay).not.toContain("shouldApplyFirstCleaningOfferCheckoutExpiry");
  });

  it("does not reuse a session whose expires_at has already passed even if status is still open", async () => {
    const { repo } = createFakeBookingRepository();
    const bookingOrder = await repo.insertBookingOrder(minimalBookingOrderInput());
    await repo.insertPaymentAttempt({
      bookingOrderId: bookingOrder.id,
      mode: "setup",
      stripeCheckoutSessionId: "cs_stale",
      stripeCustomerId: "cus_1",
      amount: null,
      paymentMethodType: null,
      packageSubtotalBeforeAchIncentive: null,
      achSavingsAmount: null,
    });

    const stripe = fakeStripeSession({
      id: "cs_stale",
      status: "open",
      expires_at: Math.floor(Date.now() / 1000) - 10,
    });
    const createSession = vi.fn(async () => ({
      id: "cs_new",
      url: "https://checkout.stripe.com/cs_new",
    }) as Stripe.Checkout.Session);

    const url = await getOrCreateCheckoutSessionUrl({
      repo,
      stripe,
      bookingOrderId: bookingOrder.id,
      mode: "setup",
      stripeCustomerId: "cus_1",
      amount: null,
      createSession,
    });

    expect(url).toBe("https://checkout.stripe.com/cs_new");
    expect(createSession).toHaveBeenCalledTimes(1);
  });
});
