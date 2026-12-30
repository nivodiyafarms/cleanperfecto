import { beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { assertNoPaymentReview } from "./create-checkout-attempt";
import { sendPrepaidPackageSuccessEmails } from "./email/send-prepaid-package-success-emails";
import { paymentReviewFulfillEvent, type PaymentReview } from "./payment-review";
import { resolvePaymentReview } from "./resolve-payment-review";
import { createFakeBookingRepository } from "./test-support/webhook-fixture-repository";
import type { NewBookingOrderRow } from "./types";
import { processStripeWebhookEvent } from "./webhook/process-stripe-webhook-event";
import { retryStuckWebhookEvents } from "./webhook/retry-stuck-webhook-events";

vi.mock("./email/send-prepaid-package-success-emails", () => ({ sendPrepaidPackageSuccessEmails: vi.fn(async () => {}) }));

function minimalBookingOrderInput(bookingType: "normal" | "prepaid_package"): NewBookingOrderRow {
  return {
    customerId: "customer_1",
    quoteRequestId: "quote_1",
    clientRequestId: `client_req_${Math.random()}`,
    bookingType,
    cleaningType: "standard",
    frequency: bookingType === "prepaid_package" ? "weekly" : "one_time",
    visitCount: bookingType === "prepaid_package" ? 6 : 1,
    paymentAuthorizationAcceptedAt: bookingType === "normal" ? new Date().toISOString() : null,
    pricingVersion: "test-version",
    pricingSnapshot: { input: {} as never, result: {} as never },
    calculatedTotal: 100,
    displayRangeLower: 100,
    displayRangeUpper: 110,
    prepaidPackageTotal: bookingType === "prepaid_package" ? 600 : null,
    effectivePricePerVisit: bookingType === "prepaid_package" ? 100 : null,
    hasStartingAtPricing: false,
    manualReviewReasons: [],
    selectedAddOnIds: [],
    serviceAddressLine1: "123 Main St",
    serviceAddressLine2: null,
    serviceCity: "Frisco",
    serviceState: "TX",
    serviceAddressIdentity: "75056|123 main st|",
    requestedDate: bookingType === "normal" ? "2026-10-01" : null,
    requestedTimeWindow: bookingType === "normal" ? "morning" : null,
    requestedStartTime: bookingType === "normal" ? "09:00" : null,
    cancellationPolicyVersion: bookingType === "normal" ? "2026-08-19" : null,
  };
}

const owner = { reason: "Owner checked Stripe", adminUserId: "admin-1", adminRole: "owner_admin" };
const verify = { ...owner, resolutionType: "payment_verified" as const };
const refund = { ...owner, resolutionType: "payment_refunded" as const, stripeRefundId: "re_1" };
const discard = { ...owner, resolutionType: "setup_discarded" as const };
const fullRefund = { id: "re_1", status: "succeeded", amount: 61000, currency: "usd" };

async function setup({ mode = "payment", received = 61000, review = {} }: { mode?: "payment" | "setup"; received?: number; review?: Partial<PaymentReview> } = {}) {
  const { repo, state } = createFakeBookingRepository();
  const paid = mode === "payment";
  const order = await repo.insertBookingOrder(minimalBookingOrderInput(paid ? "prepaid_package" : "normal"));
  await repo.updateBookingOrderStatus(order.id, "draft", paid ? "awaiting_payment" : "awaiting_payment_method");
  const attempt = await repo.insertPaymentAttempt({ bookingOrderId: order.id, mode, stripeCheckoutSessionId: "cs_1", stripeCustomerId: "cus_1", amount: paid ? 600 : null, paymentMethodType: paid ? "card" : null, packageSubtotalBeforeAchIncentive: null, achSavingsAmount: null });
  const evidence: PaymentReview = {
    requiredAt: "2026-12-20T00:00:00Z", reasonCode: "offer_window_mismatch", receivedAt: "2026-12-20T00:00:00Z", receivedStripeCustomerId: "cus_1",
    receivedAmount: paid ? received / 100 : null, receivedSubtotal: paid ? 600 : null, receivedTax: paid ? 10 : null, receivedCurrency: paid ? "usd" : null,
    ...review,
  };
  await repo.holdPaymentAttemptForReview(attempt.id, evidence, paid ? { stripePaymentIntentId: "pi_1" } : { stripeSetupIntentId: "seti_1" });

  const session = {
    id: "cs_1", livemode: false, mode, status: "complete", customer: "cus_1", metadata: { booking_order_id: order.id }, created: 1790000000,
    ...(paid
      ? { payment_status: "paid", payment_intent: "pi_1", currency: "usd", amount_subtotal: 60000, amount_total: 61000, total_details: { amount_tax: 1000, amount_discount: 0, amount_shipping: 0 } }
      : { payment_status: "no_payment_required", payment_intent: null, setup_intent: "seti_1", amount_total: null }),
  };
  const charge = { disputed: false, amount_refunded: 0 };
  const intent = { id: "pi_1", status: "succeeded", amount_received: received, currency: "usd", customer: "cus_1", payment_method: null, latest_charge: charge };
  const refunds: (typeof fullRefund)[] = [];
  const createRefund = vi.fn();
  const stripe = {
    checkout: { sessions: { retrieve: vi.fn(async () => session) } },
    paymentIntents: { retrieve: vi.fn(async () => intent) },
    setupIntents: { retrieve: vi.fn(async () => ({ id: "seti_1", status: "succeeded", customer: "cus_1" })) },
    refunds: { list: vi.fn(async () => ({ data: refunds, has_more: false })), create: createRefund },
  } as unknown as Stripe;
  const deps = { stripe, repo, paymentMode: "stripe_sandbox" as const };
  const resolve = (request: Parameters<typeof resolvePaymentReview>[2]) => resolvePaymentReview(deps, attempt.id, request);
  const status = async () => (await repo.findBookingOrderById(order.id))!.status;
  const current = async () => (await repo.findPaymentAttemptById(attempt.id))!;
  const lateWebhook = () => processStripeWebhookEvent(stripe, repo, { id: "evt_late", type: "checkout.session.completed", livemode: false, created: 1790000100, data: { object: session } } as unknown as Stripe.Event, undefined, undefined, undefined, "stripe_sandbox");
  return { repo, state, deps, stripe, attempt, evidence, session, charge, intent, refunds, createRefund, resolve, status, current, lateWebhook };
}

beforeEach(() => vi.mocked(sendPrepaidPackageSuccessEmails).mockClear());

describe("resolvePaymentReview", () => {
  it("fulfills a verified payment exactly once and keeps the evidence", async () => {
    const t = await setup();
    const first = await t.resolve(verify);
    expect(first.fulfillment).toBe("fulfilled");
    expect(await t.resolve(verify)).toEqual(first);
    await t.lateWebhook();
    await processStripeWebhookEvent(t.stripe, t.repo, paymentReviewFulfillEvent(first.resolutionId, "cs_1") as unknown as Stripe.Event, undefined, undefined, undefined, "stripe_sandbox");
    expect(await t.status()).toBe("payment_completed");
    expect(t.state.prepaidPackagesByBookingOrderId.size).toBe(1);
    expect(sendPrepaidPackageSuccessEmails).toHaveBeenCalledTimes(1);
    expect((await t.current()).review).toMatchObject(t.evidence);
    expect(await t.repo.findPaymentReviewResolution(t.attempt.id)).toMatchObject({ verifiedAmount: 610, verifiedSubtotal: 600, verifiedTax: 10, verifiedCurrency: "usd", resolvedByAdminUserId: "admin-1" });
    await expect(assertNoPaymentReview(t.repo, "quote_1")).resolves.toBeUndefined();
    t.refunds.push(fullRefund);
    await expect(t.resolve(refund)).rejects.toThrow(/already resolved/);
  });

  it.each(["owner retry", "retry sweep"])("resumes interrupted fulfillment through %s", async (how) => {
    const t = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(t.repo, "updateBookingOrderStatus").mockRejectedValueOnce(new Error("interrupted"));
    expect((await t.resolve(verify)).fulfillment).toBe("pending");
    expect(await t.status()).toBe("awaiting_payment");
    if (how === "owner retry") expect((await t.resolve(verify)).fulfillment).toBe("fulfilled");
    else expect((await retryStuckWebhookEvents(t.stripe, t.repo, undefined, undefined, undefined, new Date(), 20, "stripe_sandbox")).processed).toBe(1);
    expect(await t.status()).toBe("payment_completed");
    expect(t.state.prepaidPackagesByBookingOrderId.size).toBe(1);
    expect(sendPrepaidPackageSuccessEmails).toHaveBeenCalledTimes(1);
  });

  it("does not fulfill if the payment was refunded before the job ran", async () => {
    const t = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(t.repo, "activatePrepaidPackage").mockRejectedValueOnce(new Error("interrupted"));
    await t.resolve(verify);
    t.refunds.push(fullRefund);
    expect((await t.resolve(verify)).fulfillment).toBe("pending");
    expect(t.state.prepaidPackagesByBookingOrderId.size).toBe(0);
  });

  it("releases the hold after a succeeded full refund without fulfilling", async () => {
    const t = await setup({ received: 50000 });
    t.refunds.push({ ...fullRefund, amount: 50000 });
    expect((await t.resolve(refund)).fulfillment).toBe("not_applicable");
    await t.lateWebhook();
    expect((await t.current()).status).toBe("canceled");
    expect(await t.status()).toBe("awaiting_payment");
    expect(t.state.prepaidPackagesByBookingOrderId.size).toBe(0);
    expect(t.createRefund).not.toHaveBeenCalled();
    await expect(assertNoPaymentReview(t.repo, "quote_1")).resolves.toBeUndefined();
  });

  it.each([
    ["pending", [{ ...fullRefund, status: "pending" }]],
    ["requires_action", [{ ...fullRefund, status: "requires_action" }]],
    ["failed", [{ ...fullRefund, status: "failed" }]],
    ["partial", [{ ...fullRefund, amount: 60000 }]],
    ["wrong currency", [{ ...fullRefund, currency: "eur" }]],
    ["other refund", [{ ...fullRefund, id: "re_2" }]],
    ["split", [{ ...fullRefund, amount: 60000 }, { ...fullRefund, id: "re_2", amount: 1000 }]],
    ["missing", []],
  ])("keeps the hold for a %s refund", async (_name, refunds) => {
    const t = await setup();
    t.refunds.push(...refunds);
    await expect(t.resolve(refund)).rejects.toThrow();
    expect((await t.current()).status).toBe("processing");
    await expect(assertNoPaymentReview(t.repo, "quote_1")).rejects.toThrow();
  });

  it("discards a setup and allows another checkout", async () => {
    const t = await setup({ mode: "setup" });
    await t.resolve(discard);
    await t.lateWebhook();
    expect((await t.current()).status).toBe("canceled");
    expect(await t.status()).toBe("awaiting_payment_method");
    await expect(assertNoPaymentReview(t.repo, "quote_1")).resolves.toBeUndefined();
  });

  it("refuses underpayments, disputes, refunded payments, wrong modes and non-owners", async () => {
    const under = await setup({ received: 50000, review: { reasonCode: "received_amount_mismatch" } });
    await expect(under.resolve(verify)).rejects.toThrow(/received_amount_mismatch/);
    const t = await setup();
    await expect(t.resolve({ ...verify, adminRole: "operations" })).rejects.toThrow(/owner/);
    await expect(t.resolve({ ...verify, reason: "  " })).rejects.toThrow(/reason/);
    await expect(t.resolve(discard)).rejects.toThrow(/card setup/);
    await expect(resolvePaymentReview({ ...t.deps, paymentMode: "stripe_enabled" }, t.attempt.id, verify)).rejects.toThrow();
    t.charge.disputed = true;
    await expect(t.resolve(verify)).rejects.toThrow(/disputed/);
    t.charge.disputed = false;
    t.refunds.push(fullRefund);
    await expect(t.resolve(verify)).rejects.toThrow(/refund/);
    t.session.customer = "cus_other";
    t.refunds.length = 0;
    await expect(t.resolve(verify)).rejects.toThrow(/customer_mismatch/);
    expect((await t.current()).status).toBe("processing");
  });

  it("rejects a fulfillment job without a matching resolution", async () => {
    const t = await setup();
    await expect(processStripeWebhookEvent(t.stripe, t.repo, paymentReviewFulfillEvent("forged", "cs_1") as unknown as Stripe.Event)).rejects.toThrow();
    expect(t.state.prepaidPackagesByBookingOrderId.size).toBe(0);
  });
});
