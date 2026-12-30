import type Stripe from "stripe";
import { type PaymentMode } from "@/lib/config/runtime-env";
import { roundToCents } from "@/lib/pricing/money";
import { validatePrepaidCheckoutSettlement } from "./checkout-settlement-validation";
import type { PaymentReviewResolution, PaymentReviewResolutionType } from "./payment-review";
import type { BookingRepository } from "./repository";
import { toStripeCents } from "./stripe/money";
import type { BookingOrderRow, PaymentAttemptRow } from "./types";
import { resolveWebhookFulfillmentDecision } from "./webhook/webhook-fulfillment-guard";

/** The review stays unresolved. */
export class PaymentReviewResolutionRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentReviewResolutionRefused";
  }
}

function refuse(message: string): never {
  throw new PaymentReviewResolutionRefused(message);
}

const idOf = (v: string | { id: string } | null | undefined) => (!v ? null : typeof v === "string" ? v : v.id);
const dollars = (cents: number) => roundToCents(cents / 100);

export interface ResolutionRequest {
  resolutionType: PaymentReviewResolutionType;
  reason: string;
  adminUserId: string;
  stripeRefundId?: string | null;
}

export interface VerifiedResolution {
  resolution: PaymentReviewResolution;
  session: Stripe.Checkout.Session;
  paymentIntent: Stripe.PaymentIntent | null;
}

async function listRefunds(stripe: Stripe, paymentIntentId: string): Promise<Stripe.Refund[]> {
  const listed = await stripe.refunds.list({ payment_intent: paymentIntentId, limit: 100 });
  if (listed.has_more) refuse("Too many refunds to verify automatically.");
  // Failed and canceled refunds returned no money.
  return listed.data.filter((r) => r.status !== "failed" && r.status !== "canceled");
}

/**
 * Reads the current Stripe state and returns the evidence for one resolution.
 * Never writes to Stripe. Only the offer-window check can be waived; every
 * identity, currency and amount check must pass before a payment is verified.
 */
export async function verifyPaymentReviewResolution(
  deps: { stripe: Stripe; repo: BookingRepository; paymentMode: PaymentMode },
  attempt: PaymentAttemptRow,
  order: BookingOrderRow,
  request: ResolutionRequest
): Promise<VerifiedResolution> {
  const { stripe, repo } = deps;
  const review = attempt.review;
  if (!review || !attempt.stripeCheckoutSessionId) refuse("This checkout was never held for review.");

  const session = await stripe.checkout.sessions.retrieve(attempt.stripeCheckoutSessionId);
  const gate = resolveWebhookFulfillmentDecision(deps.paymentMode, { livemode: session.livemode });
  if (!gate.allowed) refuse(gate.reason ?? "Stripe fulfillment is not permitted in this environment.");

  const base: PaymentReviewResolution = {
    paymentAttemptId: attempt.id,
    resolutionType: request.resolutionType,
    reason: request.reason,
    resolvedByAdminUserId: request.adminUserId,
    stripePaymentIntentId: null,
    stripeRefundId: null,
    stripeSetupIntentId: null,
    stripeStatus: null,
    verifiedAmount: null,
    verifiedSubtotal: null,
    verifiedTax: null,
    verifiedCurrency: null,
  };
  const paymentIntentId = idOf(session.payment_intent);

  if (request.resolutionType === "setup_discarded") {
    if (
      attempt.mode !== "setup" || session.mode !== "setup" || paymentIntentId || attempt.stripePaymentIntentId ||
      (session.amount_total ?? 0) !== 0 || review.receivedAmount !== null || review.receivedCurrency !== null
    ) {
      refuse("Only a card setup with no funds received can be discarded.");
    }
    return { resolution: { ...base, stripeSetupIntentId: idOf(session.setup_intent) }, session, paymentIntent: null };
  }

  if (attempt.mode !== "payment" || session.mode !== "payment" || !paymentIntentId) refuse("No Stripe payment exists for this checkout.");
  if (attempt.stripePaymentIntentId && attempt.stripePaymentIntentId !== paymentIntentId) refuse("The Stripe payment does not match the recorded one.");
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["payment_method", "latest_charge"] });
  if (intent.status !== "succeeded" || !(intent.amount_received > 0)) refuse(`The Stripe payment has not succeeded (status: ${intent.status}).`);
  const charge = intent.latest_charge && typeof intent.latest_charge === "object" ? intent.latest_charge : null;
  if (!charge) refuse("The Stripe charge could not be read.");
  if (charge.disputed) refuse("This payment is disputed in Stripe.");
  if (review.receivedAmount !== null && toStripeCents(review.receivedAmount) !== intent.amount_received) refuse("Stripe's received amount differs from the recorded evidence.");
  if (review.receivedCurrency !== null && review.receivedCurrency.toLowerCase() !== intent.currency.toLowerCase()) refuse("Stripe's currency differs from the recorded evidence.");

  const refunds = await listRefunds(stripe, paymentIntentId);
  const paid = { ...base, stripePaymentIntentId: paymentIntentId, stripeStatus: "succeeded" as const, verifiedAmount: dollars(intent.amount_received), verifiedCurrency: intent.currency.toLowerCase() };

  if (request.resolutionType === "payment_refunded") {
    const refund = refunds.find((r) => r.id === request.stripeRefundId);
    if (!refund) refuse("That refund was not found on this payment, or it failed.");
    if (refund.status !== "succeeded") refuse(`The refund has not succeeded (status: ${refund.status ?? "unknown"}).`);
    if (refunds.length !== 1) refuse("This payment has more than one active refund.");
    if (refund.amount !== intent.amount_received || refund.currency.toLowerCase() !== intent.currency.toLowerCase()) refuse("The refund does not cover the full amount received.");
    return { resolution: { ...paid, stripeRefundId: refund.id }, session, paymentIntent: intent };
  }

  if (refunds.length > 0 || charge.amount_refunded > 0) refuse("This payment has a refund and cannot be verified.");
  if (session.payment_status !== "paid") refuse("Stripe does not report this checkout as paid.");
  if (order.bookingType !== "prepaid_package" || order.prepaidPackageTotal === null || order.effectivePricePerVisit === null) refuse("This booking is not a valid prepaid package.");
  const others = await repo.listPaymentAttemptsForBookingOrder(order.id);
  if (others.some((o) => o.id !== attempt.id && (o.status === "created" || o.status === "processing" || o.status === "completed"))) {
    refuse("Another checkout for this booking is active or paid.");
  }
  const customer = await repo.getCustomerForStripe(order.customerId);
  const validation = validatePrepaidCheckoutSettlement({
    bookingOrderId: order.id,
    bookingStripeCustomerId: customer?.stripeCustomerId ?? null,
    packageTotal: order.prepaidPackageTotal,
    session: {
      id: session.id,
      metadata: session.metadata,
      customer: session.customer,
      currency: session.currency,
      amount_subtotal: session.amount_subtotal ?? null,
      amount_total: session.amount_total ?? null,
      total_details: session.total_details ?? null,
      created: session.created,
    },
    paymentAttempt: attempt,
    paymentIntent: { id: paymentIntentId, amountReceived: intent.amount_received, currency: intent.currency, customer: intent.customer },
    lockedOfferPercent: null,
    offerType: null,
  });
  if (!validation.ok) refuse(`The discrepancy is unresolved (${validation.code}).`);

  return {
    resolution: { ...paid, verifiedSubtotal: dollars(session.amount_subtotal!), verifiedTax: dollars(session.total_details!.amount_tax) },
    session,
    paymentIntent: intent,
  };
}
