import "server-only";

import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import type { BookingRepository } from "./repository";
import {
  CheckoutExpiredRefreshError,
  sessionMatchesAuthorizedAmount,
} from "./resolve-quote-offer-as-of";
import type { PaymentAttemptMode, PaymentMethodType } from "./types";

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
  /** Receives a freshly generated idempotency key for exactly this one Stripe create-call. */
  createSession: (idempotencyKey: string) => Promise<Stripe.Checkout.Session>;
  /**
   * Optional gate before creating a NEW Stripe session (e.g. first-cleaning
   * offer start/cutoff). Not run on reuse of an already-open session — a
   * customer who started before the cutoff may finish within the original
   * expires_at. Reuse never extends expires_at.
   */
  assertStillBookable?: () => void;
}

function isLiveSessionReusable(
  liveSession: Stripe.Checkout.Session,
  authorizedAmount: number | null
): liveSession is Stripe.Checkout.Session & { url: string } {
  if (liveSession.status !== "open" || !liveSession.url) {
    return false;
  }
  // Defense in depth: Stripe usually flips status to "expired" at expires_at,
  // but never hand back a session whose expires_at has already passed.
  if (typeof liveSession.expires_at === "number" && liveSession.expires_at * 1000 <= Date.now()) {
    return false;
  }
  // Never reuse a payment session whose Stripe subtotal no longer matches the
  // amount this booking authorized (stale / tampered / wrong-method attempt).
  if (!sessionMatchesAuthorizedAmount(authorizedAmount, liveSession.amount_subtotal)) {
    return false;
  }
  return true;
}

/**
 * The "one active Checkout Session per booking order, safe retry after
 * expiry" half of booking-creation idempotency (the other half —
 * "one booking_orders row per submission" — lives in
 * repository.insertBookingOrder). Reuses a still-open prior attempt's
 * session URL when one exists; otherwise creates a fresh attempt with a
 * fresh Stripe idempotency key, so an expired/failed session can always be
 * retried without ever creating a second booking order — unless the
 * promotional window no longer allows a new discounted session, in which
 * case the customer is told to refresh their quote.
 */
export async function getOrCreateCheckoutSessionUrl(params: GetOrCreateCheckoutSessionUrlParams): Promise<string> {
  let priorSessionUnusable = false;
  const active = await params.repo.findActivePaymentAttempt(params.bookingOrderId);
  if (active) {
    const liveSession = await params.stripe.checkout.sessions.retrieve(active.stripeCheckoutSessionId);
    if (isLiveSessionReusable(liveSession, params.amount)) {
      // Reuse an already-open session without re-running the offer
      // start-cutoff gate: a customer who started checkout before the
      // deadline may finish within the session's original expires_at
      // (+30 min for first-cleaning promo sessions). Reuse never extends
      // expires_at and never recovers an expired/invalid session.
      return liveSession.url;
    }
    // Falls through: our DB still shows created/processing but Stripe's
    // own session status says otherwise (e.g. expired, and the expiry
    // webhook hasn't landed yet), or the open session failed amount/
    // expiry validation — create a fresh attempt below rather than
    // sending the customer to a dead or mismatched session.
    priorSessionUnusable = true;
  }

  // New sessions only — block creating a promotional discounted session
  // after the offer window / eligibility no longer allows it. Does not run
  // on reuse of a still-valid open session (see above).
  try {
    params.assertStillBookable?.();
  } catch (error) {
    // Expired/invalid discounted session + offer no longer bookable → clear
    // recovery copy. A first attempt that never opened Checkout keeps the
    // caller's original offer-refresh message.
    if (priorSessionUnusable) {
      throw new CheckoutExpiredRefreshError();
    }
    throw error;
  }

  const idempotencyKey = randomUUID();
  const session = await params.createSession(idempotencyKey);
  if (!session.url) {
    throw new Error("[booking] Stripe Checkout Session created with no url");
  }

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

  return session.url;
}
