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

/** Must match payment_attempt_review_resolutions_type_check. */
export const PAYMENT_REVIEW_RESOLUTION_TYPES = {
  payment_verified: "Payment verified — complete and fulfill once",
  payment_refunded: "Verified successful full refund — release hold, do not fulfill",
  setup_discarded: "Setup-only discarded — no funds received; permit retry",
} as const;

export type PaymentReviewResolutionType = keyof typeof PAYMENT_REVIEW_RESOLUTION_TYPES;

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
}

export interface PaymentReviewResolution {
  id: string;
  resolutionType: PaymentReviewResolutionType;
  reason: string;
  resolvedByAdminUserId: string;
  resolvedAt: string;
  stripePaymentIntentId: string | null;
  stripeRefundId: string | null;
  stripeSetupIntentId: string | null;
  verifiedAmount: number | null;
  verifiedCurrency: string | null;
}

export const PAYMENT_REVIEW_CUSTOMER_MESSAGE =
  "We've received your payment and are reviewing your booking. Please do not pay again. We'll contact you shortly.";

export const SETUP_REVIEW_CUSTOMER_MESSAGE =
  "We're reviewing your booking. Your card has not been charged. Please do not book again. We'll contact you shortly.";

export function customerReviewMessage(mode: PaymentAttemptMode): string {
  return mode === "payment" ? PAYMENT_REVIEW_CUSTOMER_MESSAGE : SETUP_REVIEW_CUSTOMER_MESSAGE;
}

/** True while review evidence exists and no terminal resolution has been recorded. */
export function isUnresolvedPaymentReview(attempt: {
  review?: PaymentReview | null;
  reviewResolution?: PaymentReviewResolution | null;
}): boolean {
  return Boolean(attempt.review && !attempt.reviewResolution);
}

export class CheckoutReviewRequiredError extends Error {
  constructor(mode: PaymentAttemptMode) {
    super(customerReviewMessage(mode));
    this.name = "CheckoutReviewRequiredError";
  }
}
