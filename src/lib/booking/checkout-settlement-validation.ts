import type { FirstCleaningOfferType } from "@/lib/offers/first-cleaning-offer";
import { roundToCents } from "@/lib/pricing/money";
import {
  FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS,
  sessionMatchesAuthorizedAmount,
  shouldApplyFirstCleaningOfferCheckoutExpiry,
  wasCheckoutSessionCreatedInsideOfferWindow,
} from "./resolve-quote-offer-as-of";

/**
 * Promo-gated website checkouts set expires_at ≈ create + 31m. Separately
 * negotiated agreed quotes and non-promo paths keep Stripe's longer default
 * lifetime and must not be rejected by promotional-window checks.
 */
export function sessionLooksLikePromoTimedCheckout(session: {
  created: number;
  expires_at?: number | null;
}): boolean {
  if (typeof session.expires_at !== "number") return false;
  return session.expires_at - session.created <= FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS + 120;
}

export type SettlementValidationResult =
  | { ok: true }
  | { ok: false; reason: string; permanent: boolean };

export interface PrepaidSettlementValidationInput {
  bookingOrderId: string;
  session: {
    id: string;
    metadata: { booking_order_id?: string | null } | null;
    customer: string | { id: string } | null;
    currency: string | null;
    amount_subtotal: number | null;
    amount_total: number | null;
    total_details: { amount_tax?: number | null } | null;
    created: number;
    expires_at?: number | null;
    payment_status: string | null;
  };
  paymentAttempt: {
    bookingOrderId: string;
    stripeCheckoutSessionId: string;
    stripeCustomerId: string | null;
    amount: number | null;
    currency: string;
  };
  lockedOfferPercent: number | null;
  offerType: FirstCleaningOfferType | null;
  newYearEndsAt?: Date | null;
}

function customerIdOf(value: string | { id: string } | null): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

/**
 * Fail-closed validation for a prepaid Checkout Session settlement.
 * Permanent failures must not activate a package; transient callers should
 * only treat thrown DB/network errors as retryable.
 */
export function validatePrepaidCheckoutSettlement(
  input: PrepaidSettlementValidationInput
): SettlementValidationResult {
  const { session, paymentAttempt, bookingOrderId } = input;

  if (session.metadata?.booking_order_id !== bookingOrderId) {
    return {
      ok: false,
      permanent: true,
      reason: `session metadata booking_order_id mismatch (session=${session.metadata?.booking_order_id ?? "null"}, expected=${bookingOrderId})`,
    };
  }
  if (paymentAttempt.bookingOrderId !== bookingOrderId) {
    return {
      ok: false,
      permanent: true,
      reason: `payment_attempt booking_order_id mismatch (attempt=${paymentAttempt.bookingOrderId}, expected=${bookingOrderId})`,
    };
  }
  if (paymentAttempt.stripeCheckoutSessionId !== session.id) {
    return {
      ok: false,
      permanent: true,
      reason: `payment_attempt session id mismatch (attempt=${paymentAttempt.stripeCheckoutSessionId}, session=${session.id})`,
    };
  }

  const sessionCustomerId = customerIdOf(session.customer);
  if (
    paymentAttempt.stripeCustomerId &&
    sessionCustomerId &&
    paymentAttempt.stripeCustomerId !== sessionCustomerId
  ) {
    return {
      ok: false,
      permanent: true,
      reason: `stripe customer mismatch (attempt=${paymentAttempt.stripeCustomerId}, session=${sessionCustomerId})`,
    };
  }

  const currency = (session.currency ?? "").toLowerCase();
  const expectedCurrency = (paymentAttempt.currency || "usd").toLowerCase();
  if (!currency || currency !== expectedCurrency) {
    return {
      ok: false,
      permanent: true,
      reason: `currency mismatch (session=${session.currency ?? "null"}, expected=${expectedCurrency})`,
    };
  }

  if (paymentAttempt.amount == null || session.amount_subtotal == null) {
    return {
      ok: false,
      permanent: true,
      reason: `missing required payment amount (attempt.amount=${paymentAttempt.amount}, session.amount_subtotal=${session.amount_subtotal})`,
    };
  }

  if (
    !sessionMatchesAuthorizedAmount(paymentAttempt.amount, session.amount_subtotal, {
      requireAmounts: true,
    })
  ) {
    return {
      ok: false,
      permanent: true,
      reason: `authorized amount mismatch (attempt.amount=${paymentAttempt.amount}, session.amount_subtotal_cents=${session.amount_subtotal})`,
    };
  }

  const taxCents = session.total_details?.amount_tax;
  if (
    taxCents != null &&
    session.amount_total != null &&
    Number.isFinite(taxCents) &&
    Number.isFinite(session.amount_total)
  ) {
    const expectedTotal = session.amount_subtotal + taxCents;
    if (Math.abs(expectedTotal - session.amount_total) > 1) {
      return {
        ok: false,
        permanent: true,
        reason: `tax/total inconsistency (subtotal=${session.amount_subtotal}, tax=${taxCents}, amount_total=${session.amount_total})`,
      };
    }
  }

  const enforcePromoWindow =
    shouldApplyFirstCleaningOfferCheckoutExpiry(input.lockedOfferPercent, input.offerType) &&
    sessionLooksLikePromoTimedCheckout(session);
  if (enforcePromoWindow) {
    const sessionCreatedAt = new Date(session.created * 1000);
    if (
      !wasCheckoutSessionCreatedInsideOfferWindow(
        sessionCreatedAt,
        input.lockedOfferPercent,
        input.offerType,
        { newYearEndsAt: input.newYearEndsAt }
      )
    ) {
      return {
        ok: false,
        permanent: true,
        reason: `session.created outside authorized first-cleaning offer window (created=${sessionCreatedAt.toISOString()}, lockedPercent=${input.lockedOfferPercent}, offerType=${input.offerType})`,
      };
    }
  }

  return { ok: true };
}

export interface SetupSettlementValidationInput {
  bookingOrderId: string;
  session: {
    id: string;
    metadata: { booking_order_id?: string | null } | null;
    customer: string | { id: string } | null;
    created: number;
    expires_at?: number | null;
  };
  paymentAttempt: {
    bookingOrderId: string;
    stripeCheckoutSessionId: string;
    stripeCustomerId: string | null;
  };
  setupIntentStatus: string;
  lockedOfferPercent: number | null;
  offerType: FirstCleaningOfferType | null;
  newYearEndsAt?: Date | null;
}

/**
 * Setup-mode settlement: SetupIntent success + booking/session identity —
 * never payment-amount comparison.
 */
export function validateSetupCheckoutSettlement(
  input: SetupSettlementValidationInput
): SettlementValidationResult {
  if (input.setupIntentStatus !== "succeeded") {
    return {
      ok: false,
      permanent: false,
      reason: `setup_intent status is ${input.setupIntentStatus}, not succeeded`,
    };
  }
  if (input.session.metadata?.booking_order_id !== input.bookingOrderId) {
    return {
      ok: false,
      permanent: true,
      reason: `session metadata booking_order_id mismatch`,
    };
  }
  if (input.paymentAttempt.bookingOrderId !== input.bookingOrderId) {
    return {
      ok: false,
      permanent: true,
      reason: `payment_attempt booking_order_id mismatch`,
    };
  }
  if (input.paymentAttempt.stripeCheckoutSessionId !== input.session.id) {
    return {
      ok: false,
      permanent: true,
      reason: `payment_attempt session id mismatch`,
    };
  }
  const sessionCustomerId = customerIdOf(input.session.customer);
  if (
    input.paymentAttempt.stripeCustomerId &&
    sessionCustomerId &&
    input.paymentAttempt.stripeCustomerId !== sessionCustomerId
  ) {
    return {
      ok: false,
      permanent: true,
      reason: `stripe customer mismatch`,
    };
  }

  const enforcePromoWindow =
    shouldApplyFirstCleaningOfferCheckoutExpiry(input.lockedOfferPercent, input.offerType) &&
    sessionLooksLikePromoTimedCheckout(input.session);
  if (enforcePromoWindow) {
    const sessionCreatedAt = new Date(input.session.created * 1000);
    if (
      !wasCheckoutSessionCreatedInsideOfferWindow(
        sessionCreatedAt,
        input.lockedOfferPercent,
        input.offerType,
        { newYearEndsAt: input.newYearEndsAt }
      )
    ) {
      return {
        ok: false,
        permanent: true,
        reason: `setup session.created outside authorized first-cleaning offer window`,
      };
    }
  }

  return { ok: true };
}

/** Helper for logging dollar totals from Stripe cents without inventing values. */
export function stripeCentsToDollars(cents: number | null | undefined): number | null {
  if (cents == null || !Number.isFinite(cents)) return null;
  return roundToCents(cents / 100);
}
