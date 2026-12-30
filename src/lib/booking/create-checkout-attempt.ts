import "server-only";

import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { CheckoutReviewRequiredError, isUnresolvedPaymentReview } from "./payment-review";
import type { BookingRepository } from "./repository";
import {
  CheckoutAlreadySettlingError,
  CheckoutExpiredRefreshError,
  CheckoutSessionConflictError,
  isOverlongLegacySessionForPromoCheckout,
  resolveAuthorizedCheckoutOffer,
  sessionMatchesAuthorizedAmount,
  shouldApplyFirstCleaningOfferCheckoutExpiry,
  wasCheckoutSessionCreatedInsideOfferWindow,
} from "./resolve-quote-offer-as-of";
import {
  buildPrepaidAchCheckoutSessionParams,
  buildPrepaidCardCheckoutSessionParams,
  buildSetupCheckoutSessionParams,
} from "./stripe/checkout-sessions";
import type { BookingOrderRow, PaymentAttemptMode, PaymentAttemptRow, PaymentMethodType } from "./types";

type CreateParams = Stripe.Checkout.SessionCreateParams;

export interface GetOrCreateCheckoutSessionUrlParams {
  repo: BookingRepository;
  stripe: Stripe;
  bookingOrderId: string;
  mode: PaymentAttemptMode;
  stripeCustomerId: string;
  /** Null for setup mode. */
  amount: number | null;
  /** Null for setup mode. */
  paymentMethodType?: PaymentMethodType | null;
  /** ACH prepaid attempts only — the trusted card subtotal before the 1% ACH incentive. Null otherwise. */
  packageSubtotalBeforeAchIncentive?: number | null;
  /** ACH prepaid attempts only — the dollar amount saved by the ACH incentive. Null otherwise. */
  achSavingsAmount?: number | null;
  /** Line item name for payment mode. */
  productName?: string;
  successUrl: string;
  cancelUrl: string;
  /**
   * Gate for creating a NEW session. Not run when reusing a valid open
   * session: a customer who started before the cutoff may finish until that
   * session's original expires_at.
   */
  assertStillBookable?: (now: Date) => void;
  /** New sessions get the promo lifetime; overlong legacy sessions are not reused. */
  requirePromoCheckoutTtl?: boolean;
  /** expires_at for a NEW session, from the same instant the gate checked. */
  resolveExpiresAtUnix?: (now: Date) => number | null;
}

const STRIPE_MIN_TTL_SECONDS = 30 * 60;
const REPLAY_TTL_MARGIN_SECONDS = 10;
/** Stripe may prune idempotency keys after 24 hours. */
const MAX_REPLAY_AGE_MS = 23 * 60 * 60_000;
/** Longer than any in-flight create request, so an absent session is final. */
const ABANDONED_AFTER_MS = 5 * 60_000;
const IN_FLIGHT_DELAYS_MS = [300, 700, 1500];

const IN_PROGRESS_MESSAGE = "Your checkout is already being prepared. Please wait a moment and try again.";

interface StripeErrorLike {
  type?: string;
  rawType?: string;
  code?: string;
  statusCode?: number;
}

function isInFlight(error: unknown): boolean {
  const e = (error ?? {}) as StripeErrorLike;
  return e.code === "idempotency_key_in_use" || e.statusCode === 409;
}

/** A definitive 400 means this key created no session. */
function isDefinitiveRejection(error: unknown): boolean {
  const e = (error ?? {}) as StripeErrorLike;
  return e.type === "StripeInvalidRequestError" && e.statusCode === 400;
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

/** Throws the customer-facing review message when any booking from this quote is under review. */
export async function assertNoPaymentReview(repo: BookingRepository, quoteRequestId: string): Promise<void> {
  const reviews = await repo.listPaymentReviewsForQuote(quoteRequestId);
  if (reviews.length === 0) return;
  throw new CheckoutReviewRequiredError(reviews.some((r) => r.mode === "payment") ? "payment" : "setup");
}

function requireMatchingAttempt(params: GetOrCreateCheckoutSessionUrlParams, attempt: PaymentAttemptRow): void {
  if (isUnresolvedPaymentReview(attempt)) throw new CheckoutReviewRequiredError(attempt.mode);
  if (attempt.status === "processing" || attempt.status === "completed") throw new CheckoutAlreadySettlingError();
  if (attempt.status !== "created") throw new CheckoutSessionConflictError(IN_PROGRESS_MESSAGE);
  if (attempt.mode !== params.mode || attempt.stripeCustomerId !== params.stripeCustomerId) {
    throw new CheckoutSessionConflictError();
  }
  if (params.mode === "payment") {
    const method = params.paymentMethodType ?? "card";
    if (
      attempt.amount == null ||
      params.amount == null ||
      Math.round(attempt.amount * 100) !== Math.round(params.amount * 100) ||
      (attempt.paymentMethodType && attempt.paymentMethodType !== method)
    ) {
      throw new CheckoutSessionConflictError();
    }
  }
}

/** Returns the session URL when it matches this request; otherwise throws. */
function requireMatchingSessionUrl(
  params: GetOrCreateCheckoutSessionUrlParams,
  session: Stripe.Checkout.Session,
  attempt: PaymentAttemptRow
): string {
  if (isUnresolvedPaymentReview(attempt)) throw new CheckoutReviewRequiredError(attempt.mode);
  if (attempt.status === "processing" || attempt.status === "completed" || session.status === "complete" || session.payment_status === "paid") {
    throw new CheckoutAlreadySettlingError();
  }
  if (session.status !== "open" || !session.url) {
    throw new CheckoutSessionConflictError(IN_PROGRESS_MESSAGE);
  }
  if (typeof session.expires_at === "number" && session.expires_at * 1000 <= Date.now()) {
    // Stripe has not confirmed expiry yet; replacing now could overlap.
    throw new CheckoutSessionConflictError(IN_PROGRESS_MESSAGE);
  }
  requireMatchingAttempt(params, attempt);

  if (session.mode !== params.mode || idOf(session.customer) !== params.stripeCustomerId || session.metadata?.booking_order_id !== params.bookingOrderId) {
    throw new CheckoutSessionConflictError();
  }

  if (params.mode === "payment") {
    const method = params.paymentMethodType ?? "card";
    const methods = session.payment_method_types;
    if (
      !sessionMatchesAuthorizedAmount(params.amount, session.amount_subtotal, { requireAmounts: true }) ||
      (session.currency ?? "").toLowerCase() !== attempt.currency.toLowerCase() ||
      (attempt.paymentMethodType && (methods?.length !== 1 || methods[0] !== method))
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

function buildParams(params: GetOrCreateCheckoutSessionUrlParams, idempotencyKey: string, expiresAtUnix: number | null): CreateParams {
  const base = {
    stripeCustomerId: params.stripeCustomerId,
    bookingOrderId: params.bookingOrderId,
    successUrl: params.successUrl,
    cancelUrl: params.cancelUrl,
    idempotencyKey,
    expiresAtUnix,
  };
  if (params.mode === "setup") return buildSetupCheckoutSessionParams(base);
  if (params.amount == null || !params.productName) throw new Error("[booking] payment checkout requires an amount and product name");
  const prepaid = { ...base, packageSubtotal: params.amount, productName: params.productName };
  return params.paymentMethodType === "us_bank_account"
    ? buildPrepaidAchCheckoutSessionParams(prepaid)
    : buildPrepaidCardCheckoutSessionParams(prepaid);
}

/** Sends the persisted request for this reservation, unchanged. */
async function sendReservedRequest(params: GetOrCreateCheckoutSessionUrlParams, attempt: PaymentAttemptRow): Promise<Stripe.Checkout.Session> {
  const reservation = attempt.reservation!;
  for (let i = 0; ; i++) {
    try {
      return await params.stripe.checkout.sessions.create(reservation.params as CreateParams, { idempotencyKey: reservation.idempotencyKey });
    } catch (error) {
      if (isInFlight(error)) {
        if (i >= IN_FLIGHT_DELAYS_MS.length) throw new CheckoutSessionConflictError(IN_PROGRESS_MESSAGE);
        await new Promise((resolve) => setTimeout(resolve, IN_FLIGHT_DELAYS_MS[i]));
        continue;
      }
      if (isDefinitiveRejection(error)) await params.repo.cancelCheckoutReservation(attempt.id);
      // Any other failure is ambiguous: keep the reservation for recovery.
      throw error;
    }
  }
}

async function attach(params: GetOrCreateCheckoutSessionUrlParams, attempt: PaymentAttemptRow, session: Stripe.Checkout.Session): Promise<PaymentAttemptRow> {
  const attached = await params.repo.attachCheckoutSession(attempt.id, session.id);
  if (attached.stripeCheckoutSessionId !== session.id) throw new CheckoutSessionConflictError();
  return attached;
}

async function findReservedSession(stripe: Stripe, attempt: PaymentAttemptRow, reservedAtMs: number): Promise<Stripe.Checkout.Session | null> {
  let startingAfter: string | undefined;
  for (let page = 0; page < 10; page++) {
    const listed = await stripe.checkout.sessions.list({
      customer: attempt.stripeCustomerId!,
      created: { gte: Math.floor(reservedAtMs / 1000) - 600 },
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    const found = listed.data.find((s) => s.metadata?.checkout_attempt_key === attempt.reservation!.idempotencyKey);
    if (found) return found;
    if (!listed.has_more || listed.data.length === 0) return null;
    startingAfter = listed.data[listed.data.length - 1].id;
  }
  throw new CheckoutSessionConflictError(IN_PROGRESS_MESSAGE);
}

function isBookable(params: GetOrCreateCheckoutSessionUrlParams, now: Date): boolean {
  try {
    params.assertStillBookable?.(now);
    return true;
  } catch {
    return false;
  }
}

/** Recovers a reservation whose session was never recorded. Null means it is released. */
async function recoverReservation(params: GetOrCreateCheckoutSessionUrlParams, attempt: PaymentAttemptRow): Promise<string | null> {
  if (!attempt.reservation || !attempt.stripeCustomerId || !attempt.createdAt) throw new CheckoutSessionConflictError();
  const now = new Date();
  const reservedAtMs = new Date(attempt.createdAt).getTime();
  const ageMs = now.getTime() - reservedAtMs;
  const expiresAt = (attempt.reservation.params as CreateParams).expires_at;
  const canReplay =
    ageMs < MAX_REPLAY_AGE_MS &&
    (expiresAt == null || expiresAt - now.getTime() / 1000 >= STRIPE_MIN_TTL_SECONDS + REPLAY_TTL_MARGIN_SECONDS) &&
    isBookable(params, now);

  let session: Stripe.Checkout.Session | null;
  if (canReplay) {
    requireMatchingAttempt(params, attempt);
    const replayed = await sendReservedRequest(params, attempt);
    // An idempotent replay returns the original response body.
    session = await params.stripe.checkout.sessions.retrieve(replayed.id);
  } else {
    session = await findReservedSession(params.stripe, attempt, reservedAtMs);
    if (!session) {
      if (ageMs < ABANDONED_AFTER_MS || !(await params.repo.cancelCheckoutReservation(attempt.id))) {
        throw new CheckoutSessionConflictError(IN_PROGRESS_MESSAGE);
      }
      return null;
    }
  }

  const attached = await attach(params, attempt, session);
  return reuseOrRelease(params, attached, session);
}

async function reuseOrRelease(params: GetOrCreateCheckoutSessionUrlParams, attempt: PaymentAttemptRow, session: Stripe.Checkout.Session): Promise<string | null> {
  if (session.status === "expired" && attempt.status === "created") {
    // Free the guarded slot even if the expiry webhook never arrived.
    await params.repo.updatePaymentAttemptBySessionId(session.id, { status: "expired" });
    return null;
  }
  return requireMatchingSessionUrl(params, session, attempt);
}

/** Reuses a live matching session, blocks on a settling one, or returns null when every attempt is over. */
async function findReusableSessionUrl(params: GetOrCreateCheckoutSessionUrlParams, attempts: PaymentAttemptRow[]): Promise<string | null> {
  const held = attempts.find((a) => isUnresolvedPaymentReview(a));
  if (held) throw new CheckoutReviewRequiredError(held.mode);
  if (attempts.some((a) => a.status === "completed" || a.status === "processing")) {
    throw new CheckoutAlreadySettlingError();
  }
  for (const attempt of attempts) {
    if (attempt.status !== "created") continue;
    const url = attempt.stripeCheckoutSessionId
      ? await reuseOrRelease(params, attempt, await params.stripe.checkout.sessions.retrieve(attempt.stripeCheckoutSessionId))
      : await recoverReservation(params, attempt);
    if (url) return url;
  }
  return null;
}

function gate(params: GetOrCreateCheckoutSessionUrlParams, now: Date, hadExpiredAttempt: boolean): void {
  try {
    params.assertStillBookable?.(now);
  } catch (error) {
    if (hadExpiredAttempt) throw new CheckoutExpiredRefreshError();
    throw error;
  }
}

/**
 * One active Checkout Session per booking order. The attempt and its exact
 * Stripe request are reserved atomically in the database before Stripe is
 * called. Existing Stripe sessions are never modified or expired here.
 */
export async function getOrCreateCheckoutSessionUrl(params: GetOrCreateCheckoutSessionUrlParams): Promise<string> {
  const attempts = await params.repo.listPaymentAttemptsForBookingOrder(params.bookingOrderId);
  const reusedUrl = await findReusableSessionUrl(params, attempts);
  if (reusedUrl) return reusedUrl;

  const hadExpiredAttempt = attempts.some((a) => a.status === "expired" || a.status === "created");

  // Every lookup is done. Only the reservation write separates this from Stripe.
  const now = new Date();
  gate(params, now, hadExpiredAttempt);
  const expiresAtUnix = params.resolveExpiresAtUnix?.(now) ?? null;
  if (params.requirePromoCheckoutTtl && (expiresAtUnix == null || expiresAtUnix - Math.floor(now.getTime() / 1000) < STRIPE_MIN_TTL_SECONDS)) {
    throw new Error("[booking] promotional checkout requires a valid expires_at");
  }

  const idempotencyKey = `bo_checkout_${params.bookingOrderId}_${randomUUID()}`;
  const reservation = await params.repo.reservePaymentAttempt({
    bookingOrderId: params.bookingOrderId,
    mode: params.mode,
    stripeCustomerId: params.stripeCustomerId,
    amount: params.amount,
    paymentMethodType: params.paymentMethodType ?? null,
    packageSubtotalBeforeAchIncentive: params.packageSubtotalBeforeAchIncentive ?? null,
    achSavingsAmount: params.achSavingsAmount ?? null,
    reservation: { idempotencyKey, params: buildParams(params, idempotencyKey, expiresAtUnix) as Record<string, unknown> },
  });

  if (!reservation.reserved) {
    if (reservation.reason === "review_required") {
      const order = await params.repo.findBookingOrderById(params.bookingOrderId);
      if (order) await assertNoPaymentReview(params.repo, order.quoteRequestId);
      throw new CheckoutReviewRequiredError(params.mode);
    }
    // A simultaneous request won the reservation; join it if it matches.
    const joined = await findReusableSessionUrl(params, await params.repo.listPaymentAttemptsForBookingOrder(params.bookingOrderId));
    if (joined) return joined;
    throw new CheckoutSessionConflictError(IN_PROGRESS_MESSAGE);
  }

  try {
    gate(params, new Date(), hadExpiredAttempt);
  } catch (error) {
    await params.repo.cancelCheckoutReservation(reservation.attempt.id);
    throw error;
  }

  const session = await sendReservedRequest(params, reservation.attempt);
  if (!session.url) throw new Error("[booking] Stripe Checkout Session created with no url");
  const attached = await attach(params, reservation.attempt, session);
  return requireMatchingSessionUrl(params, session, attached);
}

/**
 * The URL of an already-authorized promotional session that is still open.
 * Never creates, changes or extends a session.
 */
export async function findResumableCheckoutUrl(
  repo: BookingRepository,
  stripe: Stripe,
  order: BookingOrderRow,
  attempts?: PaymentAttemptRow[]
): Promise<string | null> {
  if (order.status !== "awaiting_payment" && order.status !== "awaiting_payment_method") return null;
  const offer = resolveAuthorizedCheckoutOffer(order.pricingSnapshot?.input);
  if (!offer || !shouldApplyFirstCleaningOfferCheckoutExpiry(offer.percent, offer.offerType)) return null;

  const all = attempts ?? (await repo.listPaymentAttemptsForBookingOrder(order.id));
  const open = all.filter((a) => a.status === "created" && a.stripeCheckoutSessionId);
  if (open.length !== 1 || !open[0].stripeCustomerId) return null;
  const attempt = open[0];
  const session = await stripe.checkout.sessions.retrieve(attempt.stripeCheckoutSessionId!);
  if (session.status !== "open" || typeof session.created !== "number") return null;
  if (!wasCheckoutSessionCreatedInsideOfferWindow(new Date(session.created * 1000), offer.percent, offer.offerType)) return null;
  try {
    return requireMatchingSessionUrl(
      {
        repo,
        stripe,
        bookingOrderId: order.id,
        mode: attempt.mode,
        stripeCustomerId: attempt.stripeCustomerId!,
        amount: attempt.amount,
        paymentMethodType: attempt.paymentMethodType,
        successUrl: "",
        cancelUrl: "",
        requirePromoCheckoutTtl: true,
      },
      session,
      attempt
    );
  } catch {
    return null;
  }
}

/** Resumption for a retry of the same submission after the offer window closed. */
export async function resumeCheckoutForRequest(
  repo: BookingRepository,
  getStripe: () => Stripe,
  request: { clientRequestId: string; quoteId: string; mode: PaymentAttemptMode; paymentMethodType?: PaymentMethodType }
): Promise<string | null> {
  const order = await repo.findBookingOrderByClientRequestId(request.clientRequestId);
  if (!order || order.quoteRequestId !== request.quoteId) return null;
  const attempts = await repo.listPaymentAttemptsForBookingOrder(order.id);
  if (attempts.some((a) => isUnresolvedPaymentReview(a) || a.status === "processing" || a.status === "completed")) return null;
  const open = attempts.find((a) => a.status === "created");
  if (!open || open.mode !== request.mode) return null;
  if (request.paymentMethodType && open.paymentMethodType !== request.paymentMethodType) return null;
  return findResumableCheckoutUrl(repo, getStripe(), order, attempts);
}
