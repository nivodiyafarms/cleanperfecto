import "server-only";

import type Stripe from "stripe";
import type { BookingRepository } from "./repository";
import {
  CheckoutAlreadySettlingError,
  CheckoutExpiredRefreshError,
  CheckoutSessionConflictError,
  FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS,
  isOverlongLegacySessionForPromoCheckout,
  sessionMatchesAuthorizedAmount,
} from "./resolve-quote-offer-as-of";
import type { PaymentAttemptMode, PaymentMethodType } from "./types";

export interface CreateCheckoutSessionArgs {
  idempotencyKey: string;
  /** Computed immediately before Stripe create — never earlier in the request. */
  expiresAtUnix: number | null;
}

export interface GetOrCreateCheckoutSessionUrlParams {
  repo: BookingRepository;
  stripe: Stripe;
  bookingOrderId: string;
  mode: PaymentAttemptMode;
  stripeCustomerId: string;
  /** Null for setup mode. */
  amount: number | null;
  /** Null for setup mode and for any mode where payment method isn't yet meaningful. */
  paymentMethodType?: PaymentMethodType | null;
  /** ACH prepaid attempts only — the trusted card subtotal before the 1% ACH incentive. Null otherwise. */
  packageSubtotalBeforeAchIncentive?: number | null;
  /** ACH prepaid attempts only — the dollar amount saved by the ACH incentive. Null otherwise. */
  achSavingsAmount?: number | null;
  /**
   * Creates the Stripe session. Receives a stable idempotency key for this
   * logical attempt and expiresAtUnix computed immediately before the call.
   */
  createSession: (args: CreateCheckoutSessionArgs) => Promise<Stripe.Checkout.Session>;
  /**
   * Optional gate before creating a NEW Stripe session (e.g. first-cleaning
   * offer start/cutoff). Rechecked immediately before create. Not run on
   * reuse of an already-open valid session — a customer who started before
   * the cutoff may finish within the original expires_at. Reuse never
   * extends expires_at.
   */
  assertStillBookable?: () => void;
  /**
   * When true, new sessions get promo TTL and legacy overlong open sessions
   * must not be reused. Computed by the caller from the locked offer.
   */
  requirePromoCheckoutTtl?: boolean;
  /**
   * Returns expires_at unix for a NEW session. Invoked immediately before
   * Stripe create (after eligibility recheck). Null = Stripe default lifetime.
   */
  resolveExpiresAtUnix?: () => number | null;
}

function buildStableIdempotencyKey(params: {
  bookingOrderId: string;
  attemptIndex: number;
  mode: PaymentAttemptMode;
  amount: number | null;
  paymentMethodType: PaymentMethodType | null | undefined;
}): string {
  const amountPart = params.amount == null ? "na" : String(Math.round(params.amount * 100));
  const pmPart = params.paymentMethodType ?? "na";
  return `bo_checkout_${params.bookingOrderId}_${params.attemptIndex}_${params.mode}_${amountPart}_${pmPart}`;
}

/** Returns the reusable Checkout URL, or null when the live session must not be reused. */
function reusableLiveSessionUrl(params: {
  liveSession: Stripe.Checkout.Session;
  authorizedAmount: number | null;
  requireAmounts: boolean;
  requirePromoCheckoutTtl: boolean;
}): string | null {
  const { liveSession } = params;
  if (liveSession.status !== "open" || !liveSession.url) {
    return null;
  }
  if (typeof liveSession.expires_at === "number" && liveSession.expires_at * 1000 <= Date.now()) {
    return null;
  }
  if (params.requirePromoCheckoutTtl && isOverlongLegacySessionForPromoCheckout(liveSession)) {
    return null;
  }
  if (
    !sessionMatchesAuthorizedAmount(params.authorizedAmount, liveSession.amount_subtotal, {
      requireAmounts: params.requireAmounts,
    })
  ) {
    return null;
  }
  return liveSession.url;
}

/**
 * The "one active Checkout Session per booking order, safe retry after
 * expiry" half of booking-creation idempotency (the other half —
 * "one booking_orders row per submission" — lives in
 * repository.insertBookingOrder).
 *
 * Rules:
 * - Reuse only valid, matching, unexpired sessions (never extend expires_at).
 * - Never create another payable session when one is completed or processing.
 * - Open session with a different authorized amount: block (no silent replace).
 * - Do not reuse overlong legacy sessions for newly time-limited promotions.
 * - Stable Stripe idempotency keys per logical attempt index; eligibility
 *   rechecked and expires_at computed immediately before create.
 *
 * Note: a UNIQUE partial index on one open payment_attempt per booking is
 * NOT present in the schema — concurrent duplicates are mitigated via
 * stable Stripe idempotency keys + unique session-id insert recovery, but
 * not fully eliminated at the DB layer (report separately).
 */
export async function getOrCreateCheckoutSessionUrl(params: GetOrCreateCheckoutSessionUrlParams): Promise<string> {
  const requirePromoCheckoutTtl = params.requirePromoCheckoutTtl === true;
  const requireAmounts = params.mode === "payment";

  const completed = await params.repo.findCompletedPaymentAttemptForBookingOrder(params.bookingOrderId);
  if (completed) {
    throw new CheckoutAlreadySettlingError();
  }

  let priorSessionUnusable = false;
  const active = await params.repo.findActivePaymentAttempt(params.bookingOrderId);
  if (active) {
    if (active.status === "processing") {
      throw new CheckoutAlreadySettlingError();
    }

    const liveSession = await params.stripe.checkout.sessions.retrieve(active.stripeCheckoutSessionId);

    if (liveSession.status === "complete") {
      throw new CheckoutAlreadySettlingError();
    }

    const pastExpiry =
      typeof liveSession.expires_at === "number" && liveSession.expires_at * 1000 <= Date.now();

    const reusableUrl = reusableLiveSessionUrl({
      liveSession,
      authorizedAmount: params.amount,
      requireAmounts,
      requirePromoCheckoutTtl,
    });
    if (reusableUrl) {
      return reusableUrl;
    }

    // Still-open Stripe session that we must not silently replace:
    // amount mismatch or overlong legacy under promo rules. Past expires_at
    // (status lag) is treated as unusable and may create a new attempt.
    if (liveSession.status === "open" && liveSession.url && !pastExpiry) {
      const amountMatches = sessionMatchesAuthorizedAmount(params.amount, liveSession.amount_subtotal, {
        requireAmounts,
      });
      if (!amountMatches && (requireAmounts || params.amount != null)) {
        throw new CheckoutSessionConflictError();
      }
      if (requirePromoCheckoutTtl && isOverlongLegacySessionForPromoCheckout(liveSession)) {
        throw new CheckoutSessionConflictError(
          "Your existing checkout session can't be reused for this promotional offer. Please contact CleanPerfecto — we will not open a second payment session automatically."
        );
      }
      throw new CheckoutSessionConflictError();
    }

    priorSessionUnusable = true;
  }

  try {
    params.assertStillBookable?.();
  } catch (error) {
    if (priorSessionUnusable) {
      throw new CheckoutExpiredRefreshError();
    }
    throw error;
  }

  // expires_at computed immediately before Stripe create (after eligibility).
  const expiresAtUnix = params.resolveExpiresAtUnix?.() ?? null;
  if (
    requirePromoCheckoutTtl &&
    expiresAtUnix != null &&
    expiresAtUnix - Math.floor(Date.now() / 1000) < 30 * 60
  ) {
    // Stripe rejects expires_at < creation+30m; refuse rather than under-TTL.
    throw new CheckoutExpiredRefreshError();
  }

  const attemptIndex = await params.repo.countPaymentAttempts(params.bookingOrderId);
  const idempotencyKey = buildStableIdempotencyKey({
    bookingOrderId: params.bookingOrderId,
    attemptIndex,
    mode: params.mode,
    amount: params.amount,
    paymentMethodType: params.paymentMethodType,
  });

  const session = await params.createSession({ idempotencyKey, expiresAtUnix });
  if (!session.url) {
    throw new Error("[booking] Stripe Checkout Session created with no url");
  }

  try {
    await params.repo.insertPaymentAttempt({
      bookingOrderId: params.bookingOrderId,
      mode: params.mode,
      stripeCheckoutSessionId: session.id,
      stripeCustomerId: params.stripeCustomerId,
      amount: params.amount,
      paymentMethodType: params.paymentMethodType ?? null,
      packageSubtotalBeforeAchIncentive: params.packageSubtotalBeforeAchIncentive ?? null,
      achSavingsAmount: params.achSavingsAmount ?? null,
    });
  } catch (error) {
    // Concurrent create with the same Stripe idempotency key: session
    // already inserted by the twin request — recover that row's URL.
    const existing = await params.repo.findPaymentAttemptBySessionId(session.id);
    if (existing?.stripeCheckoutSessionId === session.id && session.url) {
      return session.url;
    }
    throw error;
  }

  // Document TTL constant usage for operators reading this path.
  void FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS;

  return session.url;
}
