import type { FirstCleaningOfferType } from "@/lib/offers/first-cleaning-offer";
import { wasCheckoutSessionCreatedInsideOfferWindow } from "./resolve-quote-offer-as-of";
import { toStripeCents } from "./stripe/money";

export type SettlementValidationResult = { ok: true } | { ok: false; reason: string; permanent: boolean };

type StripeRef = string | { id: string } | null | undefined;

interface SessionIdentity {
  id: string;
  metadata: { booking_order_id?: string | null } | null;
  customer: StripeRef;
  created: number;
}

interface AttemptIdentity {
  bookingOrderId: string;
  mode: string;
  stripeCheckoutSessionId: string;
  stripeCustomerId: string | null;
}

interface AuthorizedOffer {
  lockedOfferPercent: number | null;
  offerType: FirstCleaningOfferType | null;
  newYearEndsAt?: Date | null;
}

export interface PrepaidSettlementValidationInput extends AuthorizedOffer {
  bookingOrderId: string;
  /** Frozen pre-tax package total on the booking order. */
  packageTotal: number;
  session: SessionIdentity & {
    currency: string | null | undefined;
    amount_subtotal: number | null;
    amount_total: number | null;
    total_details: { amount_tax?: number | null; amount_discount?: number | null; amount_shipping?: number | null } | null;
  };
  paymentAttempt: AttemptIdentity & {
    amount: number | null;
    currency: string;
    paymentMethodType?: string | null;
    packageSubtotalBeforeAchIncentive?: number | null;
    achSavingsAmount?: number | null;
  };
  /** The succeeded PaymentIntent behind the session. */
  paymentIntent: { amountReceived?: number | null; currency?: string | null; customer?: StripeRef } | null;
}

export interface SetupSettlementValidationInput extends AuthorizedOffer {
  bookingOrderId: string;
  session: SessionIdentity;
  paymentAttempt: AttemptIdentity;
  setupIntentStatus: string;
  setupIntentCustomer?: StripeRef;
}

function fail(reason: string): SettlementValidationResult {
  return { ok: false, permanent: true, reason };
}

function idOf(value: StripeRef): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

function isCents(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isDollars(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validateIdentity(
  bookingOrderId: string,
  mode: "setup" | "payment",
  session: SessionIdentity,
  attempt: AttemptIdentity,
  intentCustomer: StripeRef
): SettlementValidationResult {
  if (session.metadata?.booking_order_id !== bookingOrderId) {
    return fail(`session metadata booking_order_id mismatch (session=${session.metadata?.booking_order_id ?? "null"}, expected=${bookingOrderId})`);
  }
  if (attempt.bookingOrderId !== bookingOrderId) {
    return fail(`payment_attempt booking_order_id mismatch (attempt=${attempt.bookingOrderId}, expected=${bookingOrderId})`);
  }
  if (attempt.stripeCheckoutSessionId !== session.id) {
    return fail(`payment_attempt session id mismatch (attempt=${attempt.stripeCheckoutSessionId}, session=${session.id})`);
  }
  if (attempt.mode !== mode) {
    return fail(`payment_attempt mode mismatch (attempt=${attempt.mode}, expected=${mode})`);
  }
  const sessionCustomer = idOf(session.customer);
  if (!attempt.stripeCustomerId || sessionCustomer !== attempt.stripeCustomerId) {
    return fail(`stripe customer mismatch (attempt=${attempt.stripeCustomerId ?? "null"}, session=${sessionCustomer ?? "null"})`);
  }
  const intentCustomerId = idOf(intentCustomer);
  if (intentCustomerId && intentCustomerId !== attempt.stripeCustomerId) {
    return fail(`stripe intent customer mismatch (attempt=${attempt.stripeCustomerId}, intent=${intentCustomerId})`);
  }
  return { ok: true };
}

/** Uses session.created only, so late webhooks and delayed ACH stay valid. */
function validateOfferWindow(session: SessionIdentity, offer: AuthorizedOffer): SettlementValidationResult {
  if (offer.lockedOfferPercent == null) return { ok: true };
  const createdAt = new Date(typeof session.created === "number" ? session.created * 1000 : Number.NaN);
  if (wasCheckoutSessionCreatedInsideOfferWindow(createdAt, offer.lockedOfferPercent, offer.offerType, { newYearEndsAt: offer.newYearEndsAt })) {
    return { ok: true };
  }
  return fail(`session.created outside authorized first-cleaning offer window (created=${session.created}, lockedPercent=${offer.lockedOfferPercent}, offerType=${offer.offerType ?? "unknown"})`);
}

/**
 * Fail-closed validation for a prepaid Checkout Session settlement.
 * Package discounts and the ACH incentive are already inside the frozen
 * attempt amount, so the Stripe subtotal must equal it exactly, no further
 * Stripe discount or shipping is authorized, and the total must be
 * subtotal + exclusive tax.
 */
export function validatePrepaidCheckoutSettlement(input: PrepaidSettlementValidationInput): SettlementValidationResult {
  const { session, paymentAttempt: attempt, paymentIntent } = input;

  const identity = validateIdentity(input.bookingOrderId, "payment", session, attempt, paymentIntent?.customer);
  if (!identity.ok) return identity;

  const expectedCurrency = (attempt.currency ?? "").toLowerCase();
  const currency = (session.currency ?? "").toLowerCase();
  if (!expectedCurrency || currency !== expectedCurrency) {
    return fail(`currency mismatch (session=${session.currency ?? "null"}, expected=${expectedCurrency || "null"})`);
  }

  if (!isDollars(attempt.amount) || !isDollars(input.packageTotal) || !isCents(session.amount_subtotal) || !isCents(session.amount_total)) {
    return fail(`missing required payment amount (attempt.amount=${attempt.amount}, session.amount_subtotal=${session.amount_subtotal}, session.amount_total=${session.amount_total})`);
  }
  const authorized = toStripeCents(attempt.amount);
  const packageCents = toStripeCents(input.packageTotal);

  // The attempt must itself be consistent with the package being activated.
  if (attempt.paymentMethodType === "us_bank_account") {
    if (!isDollars(attempt.packageSubtotalBeforeAchIncentive) || !isDollars(attempt.achSavingsAmount)) {
      return fail("missing required ACH incentive amounts on payment_attempt");
    }
    if (toStripeCents(attempt.packageSubtotalBeforeAchIncentive) !== packageCents || packageCents - toStripeCents(attempt.achSavingsAmount) !== authorized) {
      return fail(`ACH authorization does not match package total (attempt.amount=${attempt.amount}, package=${input.packageTotal})`);
    }
  } else if (authorized !== packageCents) {
    return fail(`payment_attempt amount does not match package total (attempt.amount=${attempt.amount}, package=${input.packageTotal})`);
  }

  if (session.amount_subtotal !== authorized) {
    return fail(`authorized amount mismatch (attempt.amount=${attempt.amount}, session.amount_subtotal_cents=${session.amount_subtotal})`);
  }

  const tax = session.total_details?.amount_tax ?? 0;
  const discount = session.total_details?.amount_discount ?? 0;
  const shipping = session.total_details?.amount_shipping ?? 0;
  if (!isCents(tax) || !isCents(discount) || !isCents(shipping)) {
    return fail("invalid total_details on session");
  }
  if (discount !== 0 || shipping !== 0) {
    return fail(`unauthorized Stripe discount or shipping (discount=${discount}, shipping=${shipping})`);
  }
  if (session.amount_total !== authorized + tax) {
    return fail(`tax/total inconsistency (subtotal=${authorized}, tax=${tax}, amount_total=${session.amount_total})`);
  }

  if (!paymentIntent || !isCents(paymentIntent.amountReceived)) {
    return fail("missing required payment amount on payment_intent");
  }
  if ((paymentIntent.currency ?? "").toLowerCase() !== expectedCurrency) {
    return fail(`payment_intent currency mismatch (intent=${paymentIntent.currency ?? "null"}, expected=${expectedCurrency})`);
  }
  if (paymentIntent.amountReceived !== session.amount_total) {
    return fail(`payment_intent amount mismatch (received=${paymentIntent.amountReceived}, amount_total=${session.amount_total})`);
  }

  return validateOfferWindow(session, input);
}

/** Setup-mode settlement: a succeeded SetupIntent plus identity and offer checks. No amount comparison. */
export function validateSetupCheckoutSettlement(input: SetupSettlementValidationInput): SettlementValidationResult {
  if (input.setupIntentStatus !== "succeeded") {
    return { ok: false, permanent: false, reason: `setup_intent status is ${input.setupIntentStatus}, not succeeded` };
  }
  const identity = validateIdentity(input.bookingOrderId, "setup", input.session, input.paymentAttempt, input.setupIntentCustomer);
  if (!identity.ok) return identity;
  return validateOfferWindow(input.session, input);
}
