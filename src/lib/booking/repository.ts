import type { CompletedServiceHistoryRepository } from "@/lib/instant-quote/eligibility-repository";
import type { PaymentReview, PaymentReviewResolutionType } from "./payment-review";
import type {
  NewPaymentAttemptReservation,
  ReservePaymentAttemptResult,
  BookingOrderRow,
  BookingOrderStatus,
  NewBookingOrderRow,
  NewPaymentAttemptRow,
  NewPrepaidPackageRow,
  PaymentAttemptRow,
  PaymentAttemptStatusPatch,
  QuoteRequestForBookingRow,
  WebhookClaim,
} from "./types";

export interface ResolvePaymentAttemptReviewInput {
  paymentAttemptId: string;
  resolutionType: PaymentReviewResolutionType;
  reason: string;
  resolvedByAdminUserId: string;
  stripePaymentIntentId?: string | null;
  stripeRefundId?: string | null;
  stripeSetupIntentId?: string | null;
  verifiedAmount?: number | null;
  verifiedCurrency?: string | null;
}

export interface CustomerStripeInfo {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  stripeCustomerId: string | null;
  /** Resolved server-side from a succeeded SetupIntent only — never client-supplied. The authoritative payment method for a post-completion Pay Per Cleaning charge (see src/lib/payments/). */
  stripeDefaultPaymentMethodId: string | null;
  stripePaymentMethodBrand: string | null;
  stripePaymentMethodLast4: string | null;
}

export interface CustomerDefaultPaymentMethodPatch {
  stripePaymentMethodId: string;
  brand: string | null;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
}

/**
 * Everything the booking module needs from persistence, combined into one
 * interface (same shape as InstantQuoteRepository in
 * src/lib/instant-quote/repository.ts). CompletedServiceHistoryRepository is
 * reused, not reimplemented — a booking's fresh first-cleaning-eligibility
 * recompute uses the exact same service_visits lookups the quote pipeline
 * already trusts. See supabase-booking-repository.ts for the production
 * implementation.
 */
export interface BookingRepository extends CompletedServiceHistoryRepository {
  findQuoteRequestById(id: string): Promise<QuoteRequestForBookingRow | null>;

  getCustomerForStripe(customerId: string): Promise<CustomerStripeInfo | null>;
  setCustomerStripeId(customerId: string, stripeCustomerId: string): Promise<void>;
  /** Overwrites (never appends) — V1 has exactly one "current" saved payment method per customer. Set only from a verified succeeded SetupIntent (initial booking setup or the Update Payment Method flow). */
  setCustomerDefaultPaymentMethod(customerId: string, patch: CustomerDefaultPaymentMethodPatch): Promise<void>;

  /** Insert-or-fetch by client_request_id — see booking_orders migration comments. Always returns the single authoritative row for that token, whether this call created it or a prior one did. */
  insertBookingOrder(row: NewBookingOrderRow): Promise<BookingOrderRow>;
  findBookingOrderById(id: string): Promise<BookingOrderRow | null>;
  /**
   * Conditional UPDATE (`WHERE status = expectedStatus`). Returns whether a
   * row actually changed, so callers only fire side effects (emails,
   * package activation) on the run that performed the real transition.
   *
   * Deliberately the ONLY update method this interface exposes for
   * booking_orders. There is intentionally no method to change
   * consentVersionId, cancellationPolicyVersion,
   * cancellationPolicyTextSnapshot, paymentAuthorizationTextSnapshot, or
   * paymentAuthorizationAcceptedAt after creation — those five fields are
   * set once, at insertBookingOrder time, and are additionally enforced
   * write-once at the DB level (booking_orders_protect_consent_evidence,
   * see 20260827090600's migration) so even a direct service-role SQL
   * statement bypassing this repository entirely cannot rewrite them.
   */
  updateBookingOrderStatus(id: string, expectedStatus: BookingOrderStatus, nextStatus: BookingOrderStatus): Promise<boolean>;

  /** A still-open (created/processing) attempt for this booking order, if any — see the two-layer Checkout idempotency design. */
  findActivePaymentAttempt(bookingOrderId: string): Promise<PaymentAttemptRow | null>;
  /** The (status='completed') attempt that actually settled this booking order, if any — the original PaymentIntent a prepaid-package cancellation refund is issued against. See refund-prepaid-package.ts. Distinct from findActivePaymentAttempt, which only ever finds a still-open one. */
  findCompletedPaymentAttemptForBookingOrder(bookingOrderId: string): Promise<PaymentAttemptRow | null>;
  findBookingOrderByClientRequestId(clientRequestId: string): Promise<BookingOrderRow | null>;

  /** Every attempt for this booking, oldest first. */
  listPaymentAttemptsForBookingOrder(bookingOrderId: string): Promise<PaymentAttemptRow[]>;
  /** Unresolved review holds on any booking made from this quote (resolved history excluded). */
  listPaymentReviewsForQuote(quoteRequestId: string): Promise<PaymentAttemptRow[]>;
  /** Open ('created') attempts with a recorded session on any booking made from this quote. */
  listOpenPaymentAttemptsForQuote(quoteRequestId: string): Promise<PaymentAttemptRow[]>;
  /** Atomic database reservation, enforced by the payment_attempts guard trigger and unique index. */
  reservePaymentAttempt(row: NewPaymentAttemptReservation): Promise<ReservePaymentAttemptResult>;
  findPaymentAttemptByIdempotencyKey(idempotencyKey: string): Promise<PaymentAttemptRow | null>;
  /** Records the session once. Returns the current row, which may already carry a session. */
  attachCheckoutSession(attemptId: string, sessionId: string): Promise<PaymentAttemptRow>;
  /** Releases a reservation that never produced a session. False when a session was attached meanwhile. */
  cancelCheckoutReservation(attemptId: string): Promise<boolean>;
  /** Write-once hold (status stays 'processing'). Never touches a completed or already-held attempt. */
  holdPaymentAttemptForReview(attemptId: string, review: PaymentReview, evidence: Omit<PaymentAttemptStatusPatch, "status">): Promise<void>;
  /**
   * Owner-authorized terminal resolution via resolve_payment_attempt_review.
   * Preserves review evidence; releases the quote-level hold. Does not fulfill or refund by itself.
   */
  resolvePaymentAttemptReview(input: ResolvePaymentAttemptReviewInput): Promise<{ resolutionId: string }>;
  insertPaymentAttempt(row: NewPaymentAttemptRow): Promise<PaymentAttemptRow>;
  /** No-op on an unresolved review hold. */
  updatePaymentAttemptBySessionId(sessionId: string, patch: PaymentAttemptStatusPatch): Promise<void>;
  findPaymentAttemptBySessionId(sessionId: string): Promise<PaymentAttemptRow | null>;

  /** `insert ... on conflict (booking_order_id) do nothing` — inserted:false means a package already exists for this booking order (domain-level idempotency, independent of the webhook ledger). */
  activatePrepaidPackage(row: NewPrepaidPackageRow): Promise<{ inserted: boolean }>;

  /** Claim-or-resume a webhook event per the received/processing/processed/failed state machine — see stripe_webhook_events migration comments and claim_stripe_webhook_event(). */
  claimWebhookEvent(stripeEventId: string, eventType: string, payload: unknown): Promise<WebhookClaim>;
  /** claimToken must be the exact value returned by the claimWebhookEvent call this resolves — a conditional update, so a worker superseded by a later lease reclaim can never clobber the reclaimer's outcome. */
  markWebhookEventProcessed(eventRowId: string, claimToken: string): Promise<void>;
  markWebhookEventFailed(eventRowId: string, reason: string, claimToken: string): Promise<void>;
  /**
   * Events needing a recovery attempt right now: 'failed' (a prior
   * processing attempt threw), or 'processing' with an expired lease (a
   * worker crashed/was killed without ever reaching processed/failed).
   * Lease expiry alone doesn't schedule anything — see
   * retryStuckWebhookEvents, the cron-driven caller that actually revisits
   * these using the row's own stored payload, independent of whether
   * Stripe ever redelivers. Oldest-received-first, bounded by limit.
   */
  listStuckWebhookEvents(now: Date, leaseSeconds: number, limit: number): Promise<{ stripeEventId: string; eventType: string; payload: unknown }[]>;
}
