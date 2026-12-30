import type { ServiceVisitPaymentRow, ServiceVisitPricingRow, ServiceVisitRow } from "@/lib/scheduling/domain-types";
import { InvalidVisitStateError } from "@/lib/scheduling/errors";

/**
 * Shared settlement guard used by BOTH the online customer payment path
 * (createVisitPaymentIntent / payment links) and the owner-only outside
 * payment path (recordOutsidePayment). Either path that has already
 * settled a visit must make the other refuse — never allow duplicate
 * collection. V1 never cancels/refunds/modifies Stripe objects; it only
 * refuses further collection.
 */

export type SettlementBlockReason =
  | "already_paid"
  | "refunded"
  | "partially_refunded"
  | "processing"
  | "requires_action"
  | "stripe_intent_present"
  | "no_payment_due"
  | "pricing_paid"
  | "stripe_status_unknown";

export interface SettlementSnapshot {
  visit: Pick<ServiceVisitRow, "id" | "status">;
  pricing: Pick<ServiceVisitPricingRow, "paymentStatus" | "priceStatus"> | null;
  payment: Pick<
    ServiceVisitPaymentRow,
    "status" | "stripePaymentIntentId" | "tipConfirmedAt" | "taxSource" | "paymentMethodType"
  > | null;
  /**
   * When a Stripe PaymentIntent id exists, callers that can safely read its
   * live status should pass it. If the status cannot be determined safely,
   * pass `{ known: false }` — the guard refuses rather than guessing.
   */
  stripeIntentStatus?: { known: true; status: string } | { known: false };
}

export function getSettlementBlockReason(snapshot: SettlementSnapshot): SettlementBlockReason | null {
  const payment = snapshot.payment;
  const pricing = snapshot.pricing;

  if (pricing?.paymentStatus === "paid") {
    return "pricing_paid";
  }

  if (!payment) {
    return null;
  }

  if (payment.status === "paid") return "already_paid";
  if (payment.status === "refunded") return "refunded";
  if (payment.status === "partially_refunded") return "partially_refunded";
  if (payment.status === "no_payment_due") return "no_payment_due";
  if (payment.status === "processing") return "processing";
  if (payment.status === "requires_action") return "requires_action";

  if (payment.stripePaymentIntentId) {
    if (!snapshot.stripeIntentStatus) {
      // A local intent id without a retrieved status is treated as in-flight
      // unless the local row is already a terminal failure.
      if (payment.status !== "payment_failed") {
        return "stripe_intent_present";
      }
    } else if (!snapshot.stripeIntentStatus.known) {
      return "stripe_status_unknown";
    } else {
      const s = snapshot.stripeIntentStatus.status;
      if (s === "succeeded") return "already_paid";
      if (s === "processing") return "processing";
      if (s === "requires_action" || s === "requires_confirmation" || s === "requires_payment_method") {
        if (s === "requires_payment_method" && payment.status === "payment_failed") {
          // Dead intent left after a failed attempt — online retry / outside
          // settle may proceed once local status is payment_failed.
        } else if (s !== "requires_payment_method") {
          return s === "requires_action" ? "requires_action" : "processing";
        } else {
          return "requires_action";
        }
      }
      if (s === "canceled") {
        // Canceled intents do not block a fresh outside settlement.
      }
    }
  }

  return null;
}

export function assertVisitNotAlreadySettled(snapshot: SettlementSnapshot, actionLabel = "collect payment"): void {
  const reason = getSettlementBlockReason(snapshot);
  if (!reason) return;

  switch (reason) {
    case "already_paid":
    case "pricing_paid":
      throw new InvalidVisitStateError(`This visit is already paid — cannot ${actionLabel}.`);
    case "refunded":
    case "partially_refunded":
      throw new InvalidVisitStateError(`This visit has a refund on record — cannot ${actionLabel}.`);
    case "processing":
    case "requires_action":
    case "stripe_intent_present":
      throw new InvalidVisitStateError(`A Stripe payment is already in progress for this visit — cannot ${actionLabel}.`);
    case "stripe_status_unknown":
      throw new InvalidVisitStateError(`Stripe payment status could not be confirmed safely — cannot ${actionLabel}.`);
    case "no_payment_due":
      throw new InvalidVisitStateError(`No payment is due for this visit — cannot ${actionLabel}.`);
    default:
      throw new InvalidVisitStateError(`This visit is not eligible to ${actionLabel}.`);
  }
}

/** True when an outside (manual-tax) settlement already paid this visit. */
export function isOutsideSettlement(payment: Pick<ServiceVisitPaymentRow, "status" | "taxSource"> | null | undefined): boolean {
  return payment?.status === "paid" && payment.taxSource === "manual";
}

/**
 * Online collection entry points (confirmFinalTotalAndPay /
 * createVisitPaymentIntent / selectVisitTip) must refuse once an outside
 * settlement has already paid the visit — including when pricing.paymentStatus
 * flipped to paid under tax_source=manual. Preserves legitimate Stripe retries
 * for tip-frozen rows that still own a live PaymentIntent.
 */
export function assertOnlineCollectionNotBlockedByOutsideSettlement(
  snapshot: Pick<SettlementSnapshot, "pricing" | "payment">
): void {
  const payment = snapshot.payment;
  if (isOutsideSettlement(payment)) {
    throw new InvalidVisitStateError("This payment has already been settled through another method.");
  }
  if (snapshot.pricing?.paymentStatus === "paid" && payment?.taxSource === "manual") {
    throw new InvalidVisitStateError("This payment has already been settled through another method.");
  }
}
