import type { FirstCleaningOfferType } from "@/lib/offers/first-cleaning-offer";
import type { PaymentReviewReasonCode } from "./payment-review";
import { wasCheckoutSessionCreatedInsideOfferWindow } from "./resolve-quote-offer-as-of";
import { toStripeCents } from "./stripe/money";

export type SettlementValidationResult = { ok: true } | { ok: false; code: PaymentReviewReasonCode; reason: string };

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
  stripeCheckoutSessionId: string | null;
  stripeCustomerId: string | null;
  stripeSetupIntentId?: string | null;
  stripePaymentIntentId?: string | null;
}

interface AuthorizedOffer {
  /** Stripe customer linked to the booking's customer record. */
  bookingStripeCustomerId: string | null;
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
  paymentIntent: { id: string; amountReceived?: number | null; currency?: string | null; customer?: StripeRef } | null;
}

export interface SetupSettlementValidationInput extends AuthorizedOffer {
  bookingOrderId: string;
  session: SessionIdentity;
  paymentAttempt: AttemptIdentity;
  sessionSetupIntentId: string;
  setupIntentId: string;
  setupIntentCustomer?: StripeRef;
}

function fail(code: PaymentReviewReasonCode, reason: string): SettlementValidationResult {
  return { ok: false, code, reason };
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
  intentCustomer: StripeRef,
  bookingCustomer: string | null
): SettlementValidationResult {
  if (session.metadata?.booking_order_id !== bookingOrderId) {
    return fail("booking_mismatch", `session metadata booking_order_id mismatch (session=${session.metadata?.booking_order_id ?? "null"}, expected=${bookingOrderId})`);
  }
  if (attempt.bookingOrderId !== bookingOrderId) {
    return fail("booking_mismatch", `payment_attempt booking_order_id mismatch (attempt=${attempt.bookingOrderId}, expected=${bookingOrderId})`);
  }
  if (attempt.stripeCheckoutSessionId !== session.id) {
    return fail("booking_mismatch", `payment_attempt session id mismatch (attempt=${attempt.stripeCheckoutSessionId}, session=${session.id})`);
  }
  if (attempt.mode !== mode) {
    return fail("booking_mismatch", `payment_attempt mode mismatch (attempt=${attempt.mode}, expected=${mode})`);
  }
  const sessionCustomer = idOf(session.customer);
  if (!attempt.stripeCustomerId || sessionCustomer !== attempt.stripeCustomerId) {
    return fail("customer_mismatch", `stripe customer mismatch (attempt=${attempt.stripeCustomerId ?? "null"}, session=${sessionCustomer ?? "null"})`);
  }
  const intentCustomerId = idOf(intentCustomer);
  if (intentCustomerId !== attempt.stripeCustomerId) {
    return fail("customer_mismatch", `stripe intent customer mismatch (attempt=${attempt.stripeCustomerId}, intent=${intentCustomerId ?? "null"})`);
  }
  if (bookingCustomer !== attempt.stripeCustomerId) {
    return fail("customer_mismatch", `booking customer mismatch (attempt=${attempt.stripeCustomerId}, booking=${bookingCustomer ?? "null"})`);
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
  return fail("offer_window_mismatch", `session.created outside authorized first-cleaning offer window (created=${session.created}, lockedPercent=${offer.lockedOfferPercent}, offerType=${offer.offerType ?? "unknown"})`);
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

  const identity = validateIdentity(input.bookingOrderId, "payment", session, attempt, paymentIntent ? paymentIntent.customer : attempt.stripeCustomerId, input.bookingStripeCustomerId);
  if (!identity.ok) return identity;
  if (paymentIntent && attempt.stripePaymentIntentId && attempt.stripePaymentIntentId !== paymentIntent.id) {
    return fail("booking_mismatch", `payment_intent mismatch (attempt=${attempt.stripePaymentIntentId}, session=${paymentIntent.id})`);
  }

  const expectedCurrency = (attempt.currency ?? "").toLowerCase();
  const currency = (session.currency ?? "").toLowerCase();
  if (!expectedCurrency || currency !== expectedCurrency) {
    return fail("currency_mismatch", `currency mismatch (session=${session.currency ?? "null"}, expected=${expectedCurrency || "null"})`);
  }

  if (!isDollars(attempt.amount) || !isDollars(input.packageTotal) || !isCents(session.amount_subtotal) || !isCents(session.amount_total)) {
    return fail("missing_payment_details", `missing required payment amount (attempt.amount=${attempt.amount}, session.amount_subtotal=${session.amount_subtotal}, session.amount_total=${session.amount_total})`);
  }
  const authorized = toStripeCents(attempt.amount);
  const packageCents = toStripeCents(input.packageTotal);

  // The attempt must itself be consistent with the package being activated.
  if (attempt.paymentMethodType === "us_bank_account") {
    if (!isDollars(attempt.packageSubtotalBeforeAchIncentive) || !isDollars(attempt.achSavingsAmount)) {
      return fail("missing_payment_details", "missing required ACH incentive amounts on payment_attempt");
    }
    if (toStripeCents(attempt.packageSubtotalBeforeAchIncentive) !== packageCents || packageCents - toStripeCents(attempt.achSavingsAmount) !== authorized) {
      return fail("authorization_mismatch", `ACH authorization does not match package total (attempt.amount=${attempt.amount}, package=${input.packageTotal})`);
    }
  } else if (authorized !== packageCents || attempt.achSavingsAmount || attempt.packageSubtotalBeforeAchIncentive) {
    return fail("authorization_mismatch", `payment_attempt amount does not match package total (attempt.amount=${attempt.amount}, package=${input.packageTotal})`);
  }

  if (session.amount_subtotal !== authorized) {
    return fail("amount_mismatch", `authorized amount mismatch (attempt.amount=${attempt.amount}, session.amount_subtotal_cents=${session.amount_subtotal})`);
  }

  const tax = session.total_details?.amount_tax;
  const discount = session.total_details?.amount_discount;
  // Stripe documents amount_shipping as nullable when no shipping applies.
  const shipping = session.total_details?.amount_shipping ?? 0;
  if (!isCents(tax) || !isCents(discount) || !isCents(shipping)) {
    return fail("missing_payment_details", "missing or invalid total_details on session");
  }
  if (discount !== 0 || shipping !== 0) {
    return fail("unauthorized_adjustment", `unauthorized Stripe discount or shipping (discount=${discount}, shipping=${shipping})`);
  }
  if (session.amount_total !== authorized + tax) {
    return fail("total_mismatch", `tax/total inconsistency (subtotal=${authorized}, tax=${tax}, amount_total=${session.amount_total})`);
  }

  if (!paymentIntent || !isCents(paymentIntent.amountReceived)) {
    return fail("missing_payment_details", "missing required payment amount on payment_intent");
  }
  if ((paymentIntent.currency ?? "").toLowerCase() !== expectedCurrency) {
    return fail("currency_mismatch", `payment_intent currency mismatch (intent=${paymentIntent.currency ?? "null"}, expected=${expectedCurrency})`);
  }
  if (paymentIntent.amountReceived !== session.amount_total) {
    return fail("received_amount_mismatch", `payment_intent amount mismatch (received=${paymentIntent.amountReceived}, amount_total=${session.amount_total})`);
  }

  return validateOfferWindow(session, input);
}

/** Setup-mode settlement for a succeeded SetupIntent: identity and offer checks only. */
export function validateSetupCheckoutSettlement(input: SetupSettlementValidationInput): SettlementValidationResult {
  const { paymentAttempt: attempt, setupIntentId } = input;
  if (!setupIntentId || setupIntentId !== input.sessionSetupIntentId || (attempt.stripeSetupIntentId && attempt.stripeSetupIntentId !== setupIntentId)) {
    return fail("booking_mismatch", `setup_intent mismatch (session=${input.sessionSetupIntentId}, intent=${setupIntentId || "null"})`);
  }
  const identity = validateIdentity(input.bookingOrderId, "setup", input.session, attempt, input.setupIntentCustomer, input.bookingStripeCustomerId);
  if (!identity.ok) return identity;
  return validateOfferWindow(input.session, input);
}
