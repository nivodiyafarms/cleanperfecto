import "server-only";

import type Stripe from "stripe";
import type { BookingRepository } from "./repository";
import {
  CheckoutAlreadySettlingError,
  CheckoutExpiredRefreshError,
  CheckoutSessionConflictError,
  isOverlongLegacySessionForPromoCheckout,
  sessionMatchesAuthorizedAmount,
} from "./resolve-quote-offer-as-of";
import type { PaymentAttemptMode, PaymentAttemptRow, PaymentMethodType } from "./types";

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
  /** Creates the Stripe session for one logical attempt. */
  createSession: (args: CreateCheckoutSessionArgs) => Promise<Stripe.Checkout.Session>;
  /**
   * Gate run immediately before creating a NEW session. Not run when reusing
   * a valid open session: a customer who started before the cutoff may
   * finish until that session's original expires_at.
   */
  assertStillBookable?: (now: Date) => void;
  /** New sessions get the promo lifetime; overlong legacy sessions are not reused. */
  requirePromoCheckoutTtl?: boolean;
  /** expires_at for a NEW session, from the same instant the gate checked. */
  resolveExpiresAtUnix?: (now: Date) => number | null;
}

const STRIPE_MIN_TTL_SECONDS = 30 * 60;
const MAX_KEY_GENERATIONS = 5;
const CONFLICT_LOOKUP_DELAYS_MS = [0, 400, 1200];

const IN_PROGRESS_MESSAGE = "Your checkout is already being prepared. Please wait a moment and try again.";

/**
 * One key per logical attempt. Amount and payment method are deliberately
 * excluded so simultaneous requests (even card vs ACH) contend for the same
 * Stripe idempotency key and at most one session is created.
 */
function buildStableIdempotencyKey(bookingOrderId: string, attemptIndex: number, generation: number): string {
  const base = `bo_checkout_${bookingOrderId}_${attemptIndex}`;
  return generation === 0 ? base : `${base}_g${generation}`;
}

interface StripeErrorLike {
  type?: string;
  rawType?: string;
  code?: string;
  statusCode?: number;
  headers?: Record<string, string | undefined>;
}

function isIdempotencyConflict(error: unknown): boolean {
  const e = (error ?? {}) as StripeErrorLike;
  return e.type === "StripeIdempotencyError" || e.rawType === "idempotency_error" || e.code === "idempotency_key_in_use" || e.statusCode === 409;
}

/** Stripe replayed an earlier 4xx rejection for this key, so the key created nothing. */
function isReplayedRejection(error: unknown): boolean {
  const e = (error ?? {}) as StripeErrorLike;
  return e.type === "StripeInvalidRequestError" && e.headers?.["idempotent-replayed"] === "true";
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

/** Returns the session URL when it matches this request; otherwise throws. */
function requireMatchingSessionUrl(
  params: GetOrCreateCheckoutSessionUrlParams,
  session: Stripe.Checkout.Session,
  attempt?: PaymentAttemptRow
): string {
  if (session.status === "complete" || session.payment_status === "paid") {
    throw new CheckoutAlreadySettlingError();
  }
  if (session.status !== "open" || !session.url) {
    throw new CheckoutSessionConflictError(IN_PROGRESS_MESSAGE);
  }
  if (typeof session.expires_at === "number" && session.expires_at * 1000 <= Date.now()) {
    // Stripe has not confirmed expiry yet; replacing now could overlap.
    throw new CheckoutSessionConflictError(IN_PROGRESS_MESSAGE);
  }

  const customer = idOf(session.customer);
  const metadataBooking = session.metadata?.booking_order_id;
  if (
    (attempt && (attempt.mode !== params.mode || attempt.stripeCustomerId !== params.stripeCustomerId)) ||
    (session.mode && session.mode !== params.mode) ||
    (customer && customer !== params.stripeCustomerId) ||
    (metadataBooking && metadataBooking !== params.bookingOrderId)
  ) {
    throw new CheckoutSessionConflictError();
  }

  if (params.mode === "payment") {
    const method = params.paymentMethodType ?? null;
    const methods = session.payment_method_types;
    if (
      !sessionMatchesAuthorizedAmount(params.amount, session.amount_subtotal, { requireAmounts: true }) ||
      (attempt && !sessionMatchesAuthorizedAmount(attempt.amount, session.amount_subtotal, { requireAmounts: true })) ||
      (session.currency ?? "").toLowerCase() !== (attempt?.currency ?? "usd").toLowerCase() ||
      (method && attempt?.paymentMethodType && attempt.paymentMethodType !== method) ||
      (method && methods && (methods.length !== 1 || methods[0] !== method))
    ) {
      throw new CheckoutSessionConflictError();
    }
  }

  if (params.requirePromoCheckoutTtl && isOverlongLegacySessionForPromoCheckout(session)) {
    throw new CheckoutSessionConflictError(
      "Your existing checkout session can't be reused for this promotional offer. Please contact CleanPerfecto — we will not open a second payment session automatically."
    );
  }
  return session.url;
}

/** Reuses a live matching session, blocks on a settling one, or returns null when every attempt is over. */
async function findReusableSessionUrl(
  params: GetOrCreateCheckoutSessionUrlParams,
  attempts: PaymentAttemptRow[]
): Promise<string | null> {
  if (attempts.some((a) => a.status === "completed" || a.status === "processing")) {
    throw new CheckoutAlreadySettlingError();
  }
  for (const attempt of attempts) {
    if (attempt.status !== "created") continue;
    const session = await params.stripe.checkout.sessions.retrieve(attempt.stripeCheckoutSessionId);
    if (session.status === "expired") continue;
    return requireMatchingSessionUrl(params, session, attempt);
  }
  return null;
}

/** Finds the session another request already created under this key. */
async function findSessionForKey(
  params: GetOrCreateCheckoutSessionUrlParams,
  key: string,
  knownAttempts: number
): Promise<{ reusedUrl: string } | { session: Stripe.Checkout.Session } | null> {
  for (const delay of CONFLICT_LOOKUP_DELAYS_MS) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const attempts = await params.repo.listPaymentAttemptsForBookingOrder(params.bookingOrderId);
    if (attempts.length > knownAttempts) {
      const reusedUrl = await findReusableSessionUrl(params, attempts);
      if (reusedUrl) return { reusedUrl };
      throw new CheckoutSessionConflictError(IN_PROGRESS_MESSAGE);
    }
    const listed = await params.stripe.checkout.sessions.list({ customer: params.stripeCustomerId, limit: 100 });
    const session = listed.data.find((s) => s.metadata?.checkout_attempt_key === key);
    if (session) return { session };
  }
  return null;
}

async function recordAttempt(params: GetOrCreateCheckoutSessionUrlParams, sessionId: string): Promise<void> {
  try {
    await params.repo.insertPaymentAttempt({
      bookingOrderId: params.bookingOrderId,
      mode: params.mode,
      stripeCheckoutSessionId: sessionId,
      stripeCustomerId: params.stripeCustomerId,
      amount: params.amount,
      paymentMethodType: params.paymentMethodType ?? null,
      packageSubtotalBeforeAchIncentive: params.packageSubtotalBeforeAchIncentive ?? null,
      achSavingsAmount: params.achSavingsAmount ?? null,
    });
  } catch (error) {
    // A twin request recorded this same session first (unique session id).
    const existing = await params.repo.findPaymentAttemptBySessionId(sessionId);
    if (!existing || existing.bookingOrderId !== params.bookingOrderId) throw error;
    if (existing.status !== "created") throw new CheckoutAlreadySettlingError();
  }
}

/**
 * The "one active Checkout Session per booking order, safe retry after
 * expiry" half of booking-creation idempotency (the other half lives in
 * repository.insertBookingOrder). Existing Stripe sessions are never
 * modified or expired here.
 *
 * Concurrency: the schema has no unique index on one open attempt per
 * booking, and a row cannot be reserved before creation because
 * stripe_checkout_session_id is NOT NULL. The Stripe idempotency key is the
 * atomic guard. If a retry carries different parameters (a later
 * expires_at), the session originally created under that key is adopted
 * unchanged.
 */
export async function getOrCreateCheckoutSessionUrl(params: GetOrCreateCheckoutSessionUrlParams): Promise<string> {
  const attempts = await params.repo.listPaymentAttemptsForBookingOrder(params.bookingOrderId);
  const reusedUrl = await findReusableSessionUrl(params, attempts);
  if (reusedUrl) return reusedUrl;

  const hadExpiredAttempt = attempts.some((a) => a.status === "expired" || a.status === "created");

  for (let generation = 0; generation < MAX_KEY_GENERATIONS; generation++) {
    const idempotencyKey = buildStableIdempotencyKey(params.bookingOrderId, attempts.length, generation);

    const now = new Date();
    try {
      params.assertStillBookable?.(now);
    } catch (error) {
      if (hadExpiredAttempt) throw new CheckoutExpiredRefreshError();
      throw error;
    }
    const expiresAtUnix = params.resolveExpiresAtUnix?.(now) ?? null;
    if (params.requirePromoCheckoutTtl && (expiresAtUnix == null || expiresAtUnix - Math.floor(now.getTime() / 1000) < STRIPE_MIN_TTL_SECONDS)) {
      throw new Error("[booking] promotional checkout requires a valid expires_at");
    }

    let session: Stripe.Checkout.Session;
    let url: string;
    try {
      session = await params.createSession({ idempotencyKey, expiresAtUnix });
      if (!session.url) {
        throw new Error("[booking] Stripe Checkout Session created with no url");
      }
      url = session.url;
    } catch (error) {
      if (isReplayedRejection(error)) continue;
      if (!isIdempotencyConflict(error)) throw error;

      const found = await findSessionForKey(params, idempotencyKey, attempts.length);
      if (!found) throw new CheckoutSessionConflictError(IN_PROGRESS_MESSAGE);
      if ("reusedUrl" in found) return found.reusedUrl;
      if (found.session.status === "expired") continue;
      session = found.session;
      url = requireMatchingSessionUrl(params, session);
    }

    await recordAttempt(params, session.id);
    return url;
  }
  throw new CheckoutSessionConflictError(IN_PROGRESS_MESSAGE);
}
