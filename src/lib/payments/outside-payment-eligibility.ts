import type { ServiceVisitPaymentRow, ServiceVisitPricingRow, ServiceVisitRow } from "@/lib/scheduling/domain-types";
import { getSettlementBlockReason, type SettlementSnapshot } from "./settlement-guard";

export type OutsidePaymentIneligibilityReason =
  | "not_owner"
  | "cancelled"
  | "unconfirmed_request"
  | "prepaid"
  | "recurring"
  | "no_booking"
  | "booking_price_missing"
  | "booking_type_blocked"
  | "pending_customer_approval"
  | "revision_in_progress"
  | "ambiguous_adjustments"
  | "pricing_ineligible"
  | "already_settled"
  | "stripe_in_flight"
  | "payment_ineligible"
  | "no_service_amount";

export interface OutsidePaymentEligibilityInput {
  isOwner: boolean;
  visit: ServiceVisitRow;
  pricing: ServiceVisitPricingRow | null;
  payment: ServiceVisitPaymentRow | null;
  booking: {
    calculatedTotal: number | null;
    bookingType: string | null;
    frequency: string | null;
  } | null;
  stripeIntentStatus?: SettlementSnapshot["stripeIntentStatus"];
}

export interface OutsidePaymentEligibility {
  eligible: boolean;
  reason: OutsidePaymentIneligibilityReason | null;
  /** Authoritative service amount the form must use (confirmed pricing or frozen booking). */
  serviceAmount: number | null;
  /** Visit still needs the completion confirmation checkbox. */
  needsCompletionConfirmation: boolean;
  source: "confirmed_pricing" | "frozen_booking" | null;
}

/**
 * Read-only eligibility for the owner-only Record Outside Payment UI and
 * pre-flight checks. The DB RPC re-validates every condition under the
 * advisory lock — this never authorizes a write on its own.
 */
export function evaluateOutsidePaymentEligibility(input: OutsidePaymentEligibilityInput): OutsidePaymentEligibility {
  const ineligible = (reason: OutsidePaymentIneligibilityReason): OutsidePaymentEligibility => ({
    eligible: false,
    reason,
    serviceAmount: null,
    needsCompletionConfirmation: false,
    source: null,
  });

  if (!input.isOwner) return ineligible("not_owner");

  const { visit, pricing, payment, booking } = input;

  if (visit.status === "cancelled") return ineligible("cancelled");
  if (visit.status === "requested") return ineligible("unconfirmed_request");
  if (visit.status !== "scheduled" && visit.status !== "work_finished" && visit.status !== "completed") {
    return ineligible("unconfirmed_request");
  }

  if (visit.prepaidPackageId) return ineligible("prepaid");
  if (visit.recurringScheduleId) return ineligible("recurring");
  if (visit.frequency != null && visit.frequency !== "one_time") return ineligible("recurring");

  if (!booking || !visit.bookingOrderId) return ineligible("no_booking");
  if (booking.calculatedTotal == null || !Number.isFinite(booking.calculatedTotal)) {
    return ineligible("booking_price_missing");
  }
  if (
    booking.bookingType === "prepaid_package" ||
    booking.bookingType === "recurring" ||
    (booking.frequency != null && booking.frequency !== "one_time")
  ) {
    return ineligible("booking_type_blocked");
  }

  const settlementReason = getSettlementBlockReason({
    visit,
    pricing,
    payment,
    stripeIntentStatus: input.stripeIntentStatus,
  });
  if (settlementReason === "already_paid" || settlementReason === "pricing_paid" || settlementReason === "no_payment_due") {
    return ineligible("already_settled");
  }
  if (
    settlementReason === "refunded" ||
    settlementReason === "partially_refunded"
  ) {
    return ineligible("already_settled");
  }
  if (
    settlementReason === "processing" ||
    settlementReason === "requires_action" ||
    settlementReason === "stripe_intent_present" ||
    settlementReason === "stripe_status_unknown"
  ) {
    return ineligible("stripe_in_flight");
  }

  if (payment && payment.status !== "created" && payment.status !== "payment_failed") {
    return ineligible("payment_ineligible");
  }

  if (pricing?.priceStatus === "pending_customer_approval" || pricing?.requiresCustomerApproval) {
    return ineligible("pending_customer_approval");
  }
  if (pricing?.priceStatus === "revision_in_progress") {
    return ineligible("revision_in_progress");
  }
  if (pricing && ((pricing.customChargeAmount ?? 0) !== 0 || (pricing.customDiscountAmount ?? 0) !== 0)) {
    return ineligible("ambiguous_adjustments");
  }

  let serviceAmount: number | null = null;
  let source: OutsidePaymentEligibility["source"] = null;

  if (pricing?.priceStatus === "confirmed") {
    serviceAmount = pricing.amountDueFromCustomer;
    source = "confirmed_pricing";
  } else if (pricing?.priceStatus === "estimated") {
    if (visit.status === "completed") {
      return ineligible("pricing_ineligible");
    }
    if (round2(pricing.amountDueFromCustomer) !== round2(booking.calculatedTotal)) {
      return ineligible("pricing_ineligible");
    }
    serviceAmount = booking.calculatedTotal;
    source = "frozen_booking";
  } else if (!pricing) {
    serviceAmount = booking.calculatedTotal;
    source = "frozen_booking";
  } else {
    return ineligible("pricing_ineligible");
  }

  if (serviceAmount == null || serviceAmount < 0) return ineligible("no_service_amount");

  return {
    eligible: true,
    reason: null,
    serviceAmount: round2(serviceAmount),
    needsCompletionConfirmation: visit.status === "scheduled" || visit.status === "work_finished",
    source,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
