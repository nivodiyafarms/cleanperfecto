import type { PaymentAttemptMode } from "./types";

/** Must match payment_attempts_review_reason_check in the payment safety migration. */
export const PAYMENT_REVIEW_REASONS = {
  booking_mismatch: "Stripe session does not match this booking",
  customer_mismatch: "Stripe customer does not match this booking",
  invalid_booking: "Booking is not a valid prepaid package",
  missing_payment_details: "Required payment details are missing",
  currency_mismatch: "Currency does not match",
  authorization_mismatch: "Authorized checkout amount does not match the package price",
  amount_mismatch: "Subtotal does not match the authorized amount",
  unauthorized_adjustment: "Unexpected Stripe discount or shipping",
  total_mismatch: "Total does not equal subtotal plus tax",
  received_amount_mismatch: "Amount received does not match the checkout total",
  offer_window_mismatch: "Checkout was not created inside the promotional offer window",
  duplicate_settlement: "Another checkout for this booking is already active or paid",
} as const;

export type PaymentReviewReasonCode = keyof typeof PAYMENT_REVIEW_REASONS;

export interface PaymentReview {
  requiredAt: string;
  reasonCode: PaymentReviewReasonCode;
  /** Dollars actually received. Null for setup mode or when Stripe reported none. */
  receivedAmount: number | null;
  receivedSubtotal: number | null;
  receivedTax: number | null;
  receivedCurrency: string | null;
  receivedAt: string;
  receivedStripeCustomerId: string | null;
  /** Present only after a terminal resolution. The evidence above is kept. */
  resolvedAt?: string;
}

/** Must match the resolution ledger's shape check in the payment safety migration. */
export const PAYMENT_REVIEW_RESOLUTIONS = {
  payment_verified: "Payment verified for fulfillment",
  payment_refunded: "Payment refunded in full",
  setup_discarded: "Card setup discarded",
} as const;

export type PaymentReviewResolutionType = keyof typeof PAYMENT_REVIEW_RESOLUTIONS;

export function isPaymentReviewResolutionType(value: unknown): value is PaymentReviewResolutionType {
  return typeof value === "string" && Object.hasOwn(PAYMENT_REVIEW_RESOLUTIONS, value);
}

/** One terminal ledger row. Amounts and status are read from Stripe by the server. */
export interface PaymentReviewResolution {
  paymentAttemptId: string;
  resolutionType: PaymentReviewResolutionType;
  reason: string;
  resolvedByAdminUserId: string;
  stripePaymentIntentId: string | null;
  stripeRefundId: string | null;
  stripeSetupIntentId: string | null;
  stripeStatus: "succeeded" | null;
  verifiedAmount: number | null;
  verifiedSubtotal: number | null;
  verifiedTax: number | null;
  verifiedCurrency: string | null;
}

export type RecordedPaymentReviewResolution = PaymentReviewResolution & { id: string; resolvedAt: string };

/** True while a review still blocks checkout for its quote. */
export function hasUnresolvedReview(attempt: { review?: PaymentReview | null }): boolean {
  return Boolean(attempt.review && !attempt.review.resolvedAt);
}

/** Internal job that resolve_payment_attempt_review queues in stripe_webhook_events. */
export const PAYMENT_REVIEW_FULFILL_EVENT = "cleanperfecto.payment_review.fulfill";

export function paymentReviewFulfillEvent(resolutionId: string, sessionId: string) {
  return { id: `payment_review_resolution:${resolutionId}`, type: PAYMENT_REVIEW_FULFILL_EVENT, data: { object: { id: sessionId } } };
}

export const PAYMENT_REVIEW_CUSTOMER_MESSAGE =
  "We've received your payment and are reviewing your booking. Please do not pay again. We'll contact you shortly.";

export const SETUP_REVIEW_CUSTOMER_MESSAGE =
  "We're reviewing your booking. Your card has not been charged. Please do not book again. We'll contact you shortly.";

export function customerReviewMessage(mode: PaymentAttemptMode): string {
  return mode === "payment" ? PAYMENT_REVIEW_CUSTOMER_MESSAGE : SETUP_REVIEW_CUSTOMER_MESSAGE;
}

export class CheckoutReviewRequiredError extends Error {
  constructor(mode: PaymentAttemptMode) {
    super(customerReviewMessage(mode));
    this.name = "CheckoutReviewRequiredError";
  }
}
