/**
 * Admin Batch 2 — display-only financial visibility helpers.
 *
 * Pure functions over already-persisted facts (package rows, visit pricing,
 * saved CalculationResult snapshots, payment rows). Never recalculates
 * pricing via calculateEstimate() and never invents missing historical
 * components. Safe to unit-test without a database.
 */

import { roundToCents } from "@/lib/pricing/money";
import { resolveCustomerBookingPrice } from "@/lib/pricing/customer-booking-price";
import type { CalculationResult, FrequencyId } from "@/lib/pricing/types";

// ---------------------------------------------------------------------------
// List / Final Scope price wording
// ---------------------------------------------------------------------------

export type AdminListPriceDisplay =
  | { kind: "booked_price"; amount: number; label: string }
  | { kind: "covered_by_prepaid"; label: string }
  | { kind: "scheduled_visit_price"; amount: number; label: string }
  | { kind: "final_total"; amount: number; label: string }
  | { kind: "quoted_range"; lower: number; upper: number; label: string }
  | { kind: "price_not_yet_available"; label: string };

export interface ResolveAdminListPriceInput {
  isPrepaidPackage: boolean;
  isRecurring: boolean;
  /** booking_orders.calculated_total — already the customer booking price when present. */
  bookedTotal: number | null;
  quotedRangeLower: number | null;
  quotedRangeUpper: number | null;
  /**
   * Confirmed (or otherwise finalized) service_visit_pricing for this visit.
   * Used for one-time visits with no linked booking, and for finalized totals.
   */
  visitPricing: {
    priceStatus: string;
    totalAmount: number;
    amountDueFromCustomer: number;
    paymentStatus: string;
  } | null;
  /** Active recurring scope approved base for subsequent recurring visits. */
  recurringApprovedBaseAmount: number | null;
}

/**
 * Context-specific admin list/summary price wording.
 * Customers continue to see only one price (range upper) elsewhere — this is admin-only.
 */
export function resolveAdminListPriceDisplay(input: ResolveAdminListPriceInput): AdminListPriceDisplay {
  const pricing = input.visitPricing;
  // "Final total" only after the visit's payment has settled (or been
  // refunded). Confirmed-but-unpaid pricing on the Requests list is still
  // a booked price — Finalize & Send has not completed collection yet.
  const isSettledPayment =
    pricing != null &&
    (pricing.paymentStatus === "paid" ||
      pricing.paymentStatus === "partially_refunded" ||
      pricing.paymentStatus === "refunded");

  if (isSettledPayment && pricing) {
    return {
      kind: "final_total",
      amount: pricing.totalAmount,
      label: `Final total: $${formatPlainMoney(pricing.totalAmount)}`,
    };
  }

  if (input.isPrepaidPackage) {
    if (pricing != null && pricing.amountDueFromCustomer > 0) {
      return {
        kind: "booked_price",
        amount: pricing.amountDueFromCustomer,
        label: `Booked price: $${formatPlainMoney(pricing.amountDueFromCustomer)}`,
      };
    }
    return { kind: "covered_by_prepaid", label: "Covered by prepaid package" };
  }

  if (input.isRecurring) {
    const amount =
      pricing?.totalAmount ??
      input.recurringApprovedBaseAmount ??
      input.bookedTotal;
    if (amount != null) {
      return {
        kind: "scheduled_visit_price",
        amount,
        label: `Scheduled visit price: $${formatPlainMoney(amount)}`,
      };
    }
    return { kind: "price_not_yet_available", label: "Price not yet available" };
  }

  // One-time / agreed — prefer booked total, then confirmed visit pricing
  // (including one-time visits with no linked booking_order_id).
  if (input.bookedTotal != null) {
    return {
      kind: "booked_price",
      amount: input.bookedTotal,
      label: `Booked price: $${formatPlainMoney(input.bookedTotal)}`,
    };
  }

  if (pricing != null && pricing.priceStatus === "confirmed") {
    return {
      kind: "booked_price",
      amount: pricing.totalAmount,
      label: `Booked price: $${formatPlainMoney(pricing.totalAmount)}`,
    };
  }

  if (input.quotedRangeLower != null && input.quotedRangeUpper != null) {
    return {
      kind: "quoted_range",
      lower: input.quotedRangeLower,
      upper: input.quotedRangeUpper,
      label: `Quoted: $${formatPlainMoney(input.quotedRangeLower)}–$${formatPlainMoney(input.quotedRangeUpper)}`,
    };
  }

  return { kind: "price_not_yet_available", label: "Price not yet available" };
}

/** Final Scope fallback copy when no visit pricing row exists yet. */
export type FinalScopeEstimateCopy =
  | { kind: "one_time_baseline"; bookedTotal: number; additionalCharges: number; adjustments: number; totalToSend: number }
  | { kind: "prepaid_covered"; label: string }
  | { kind: "recurring_scheduled"; amount: number | null; label: string }
  | { kind: "price_not_yet_available"; label: string };

export function resolveFinalScopeEstimateCopy(input: {
  bookedTotal: number | null;
  hasVisitPricing: boolean;
  isPrepaidPackage: boolean;
  isRecurring: boolean;
  recurringApprovedBaseAmount?: number | null;
}): FinalScopeEstimateCopy {
  if (input.hasVisitPricing) {
    return { kind: "price_not_yet_available", label: "Price not yet available" };
  }
  if (input.isPrepaidPackage) {
    return { kind: "prepaid_covered", label: "Covered by prepaid package" };
  }
  if (input.isRecurring) {
    const amount = input.recurringApprovedBaseAmount ?? input.bookedTotal;
    return {
      kind: "recurring_scheduled",
      amount,
      label:
        amount != null
          ? `Scheduled visit price: $${formatPlainMoney(amount)}`
          : "Price not yet available",
    };
  }
  if (input.bookedTotal != null) {
    return {
      kind: "one_time_baseline",
      bookedTotal: input.bookedTotal,
      additionalCharges: 0,
      adjustments: 0,
      totalToSend: input.bookedTotal,
    };
  }
  return { kind: "price_not_yet_available", label: "Price not yet available" };
}

// ---------------------------------------------------------------------------
// Prepaid package summary
// ---------------------------------------------------------------------------

export interface PrepaidPackageSummaryDisplay {
  packagePaid: number | null;
  packagePaidVerified: boolean;
  totalVisits: number;
  visitsUsed: number;
  visitsRemaining: number;
  valuePerVisit: number;
  paymentCoverage: "Prepaid";
  additionalServices: number;
  amountToCollect: number;
}

/**
 * Builds the admin prepaid package summary for a visit.
 * packagePaid is only treated as verified when the package row records a
 * real paid principal (never assumed from purchase intent alone).
 */
export function resolvePrepaidPackageSummary(input: {
  packageStatus: string | null;
  packageTotalPaid: number | null | undefined;
  purchasedVisitCount: number;
  remainingVisitCount: number;
  effectivePricePerVisit: number;
  /** Extra services on THIS visit that are not covered by the package. */
  additionalServicesAmount: number;
}): PrepaidPackageSummaryDisplay {
  const packagePaid =
    typeof input.packageTotalPaid === "number" && Number.isFinite(input.packageTotalPaid)
      ? input.packageTotalPaid
      : null;
  const packagePaidVerified =
    packagePaid != null &&
    packagePaid > 0 &&
    input.packageStatus !== null &&
    input.packageStatus !== "cancelled";

  const visitsUsed = Math.max(0, input.purchasedVisitCount - input.remainingVisitCount);
  const additionalServices = Math.max(0, roundToCents(input.additionalServicesAmount));
  // Fully covered visit → $0; unpaid extras remain collectible.
  const amountToCollect = additionalServices;

  return {
    packagePaid,
    packagePaidVerified,
    totalVisits: input.purchasedVisitCount,
    visitsUsed,
    visitsRemaining: input.remainingVisitCount,
    valuePerVisit: input.effectivePricePerVisit,
    paymentCoverage: "Prepaid",
    additionalServices,
    amountToCollect,
  };
}

// ---------------------------------------------------------------------------
// Recurring plan summary
// ---------------------------------------------------------------------------

export interface RecurringPlanSummaryDisplay {
  frequencyLabel: string;
  scheduleLabel: string;
  firstVisitPrice: number | null;
  firstVisitDiscount: number | null;
  regularVisitPrice: number | null;
  thisVisitExtras: number;
  currentVisitTotal: number | null;
  isFirstVisit: boolean;
}

export function getRecurringScheduleLabel(frequency: string | null | undefined): string {
  switch (frequency) {
    case "weekly":
      return "Every 7 days";
    case "biweekly":
      return "Every 14 days";
    case "every_4_weeks":
      return "Every 28 days";
    default:
      return frequency ?? "—";
  }
}

export function getRecurringFrequencyLabel(frequency: string | null | undefined): string {
  switch (frequency) {
    case "weekly":
      return "Weekly";
    case "biweekly":
      return "Biweekly";
    case "every_4_weeks":
      return "Every 4 weeks";
    default:
      return frequency ?? "—";
  }
}

/**
 * Recurring plan financial summary for the visit's approved scope version.
 * Never substitutes the original promotional first-visit amount for later visits.
 */
export function resolveRecurringPlanSummary(input: {
  frequency: string | null;
  visitNumber: number | null;
  /** Customer booking price on the originating booking (first visit). */
  firstVisitPrice: number | null;
  firstVisitDiscount: number | null;
  /** Active recurring_scope_versions.approved_base_amount for subsequent visits. */
  regularVisitPrice: number | null;
  thisVisitExtras: number;
  /** Authoritative total for THIS visit when known (visit pricing or booking). */
  currentVisitTotal: number | null;
}): RecurringPlanSummaryDisplay {
  const isFirstVisit = input.visitNumber == null || input.visitNumber <= 1;
  const extras = Math.max(0, roundToCents(input.thisVisitExtras));

  let currentVisitTotal = input.currentVisitTotal;
  if (currentVisitTotal == null) {
    const base = isFirstVisit ? input.firstVisitPrice : input.regularVisitPrice;
    currentVisitTotal = base != null ? roundToCents(base + extras) : null;
  }

  return {
    frequencyLabel: getRecurringFrequencyLabel(input.frequency),
    scheduleLabel: getRecurringScheduleLabel(input.frequency),
    firstVisitPrice: input.firstVisitPrice,
    firstVisitDiscount: input.firstVisitDiscount,
    regularVisitPrice: input.regularVisitPrice,
    thisVisitExtras: extras,
    currentVisitTotal,
    isFirstVisit,
  };
}

// ---------------------------------------------------------------------------
// Payment history (display-only)
// ---------------------------------------------------------------------------

export type AdminPaymentMethodLabel = "Stripe" | "Cash" | "Zelle" | "—";

export interface AdminPaymentHistoryEntry {
  paymentMethod: AdminPaymentMethodLabel;
  paymentStatus: string;
  paymentDate: string | null;
  serviceAmount: number;
  taxAmount: number | null;
  tipAmount: number | null;
  amountRefunded: number;
  netReceived: number;
  /**
   * Verified outstanding balance still owed by the customer.
   * A refund NEVER increases this — refunds reduce net received only.
   */
  outstandingBalance: number;
}

export function formatPaymentMethodLabel(
  paymentMethodType: string | null | undefined
): AdminPaymentMethodLabel {
  switch (paymentMethodType) {
    case "stripe_card":
      return "Stripe";
    case "cash":
      return "Cash";
    case "zelle":
      return "Zelle";
    default:
      return "—";
  }
}

/**
 * Maps one service_visit_payments row (or a prior-attempt snapshot) into
 * admin Payment History fields. Refunds reduce net received and never create
 * a new outstanding customer balance.
 */
export function resolvePaymentHistoryEntry(input: {
  paymentMethodType: string | null;
  status: string;
  paidAt: Date | string | null;
  createdAt?: Date | string | null;
  approvedAmount: number;
  taxAmount: number | null;
  tipAmount: number | null;
  totalAmount: number | null;
  refundedAmount: number;
  /** Visit pricing amount still due when this payment has not settled. */
  amountDueFromCustomer?: number | null;
}): AdminPaymentHistoryEntry {
  const serviceAmount = input.approvedAmount;
  const taxAmount = input.taxAmount;
  const tipAmount = input.tipAmount;
  const amountRefunded = Math.max(0, input.refundedAmount ?? 0);

  const grossCollected =
    input.status === "paid" ||
    input.status === "partially_refunded" ||
    input.status === "refunded"
      ? (input.totalAmount ?? roundToCents(serviceAmount + (taxAmount ?? 0) + (tipAmount ?? 0)))
      : 0;

  const netReceived = Math.max(0, roundToCents(grossCollected - amountRefunded));

  const settled =
    input.status === "paid" ||
    input.status === "partially_refunded" ||
    input.status === "refunded" ||
    input.status === "no_payment_due";

  // Outstanding = what the customer still owes for the service — never
  // inflated by a refund. After any settlement, outstanding is $0 even if
  // a partial/full refund was issued (refund ≠ new balance due).
  const outstandingBalance = settled
    ? 0
    : Math.max(0, roundToCents(input.amountDueFromCustomer ?? serviceAmount));

  const paymentDateSource = input.paidAt ?? input.createdAt ?? null;
  const paymentDate =
    paymentDateSource == null
      ? null
      : paymentDateSource instanceof Date
        ? paymentDateSource.toISOString()
        : String(paymentDateSource);

  return {
    paymentMethod: formatPaymentMethodLabel(input.paymentMethodType),
    paymentStatus: formatPaymentStatusLabel(input.status),
    paymentDate,
    serviceAmount,
    taxAmount,
    tipAmount,
    amountRefunded,
    netReceived,
    outstandingBalance,
  };
}

function formatPaymentStatusLabel(status: string): string {
  switch (status) {
    case "paid":
      return "Paid";
    case "partially_refunded":
      return "Partially refunded";
    case "refunded":
      return "Refunded";
    case "created":
      return "Pending";
    case "processing":
      return "Processing";
    case "failed":
      return "Failed";
    case "canceled":
    case "cancelled":
      return "Canceled";
    case "no_payment_due":
      return "No payment due";
    default:
      return status;
  }
}

// ---------------------------------------------------------------------------
// Admin-only pricing breakdown from a saved CalculationResult
// ---------------------------------------------------------------------------

export interface AdminPricingBreakdownLine {
  /** Stable key for tests / React keys — never invent labels not justified by saved fields. */
  key: string;
  label: string;
  amount: number;
  sign: "add" | "subtract" | "info";
}

export interface AdminPricingBreakdown {
  lines: AdminPricingBreakdownLine[];
  internalCalculatedTotal: number | null;
  customerBookingPrice: number | null;
  displayedPriceAdjustment: number | null;
  missingSnapshot: boolean;
}

/**
 * Builds the collapsed "How this price was calculated — Admin only" lines
 * from a SAVED CalculationResult (and optional persisted customer booking
 * price). Calculation order matches calculate-estimate.ts:
 * base → rooms → special rooms → square footage (derived from saved algebra)
 * → condition → supplies → travel → add-ons → discount → move floor →
 * Complete upgrade → internal calculated → displayed adjustment → customer price.
 *
 * Trace note (LJAMARRO-style): when moveFloorApplied is true, the lift from
 * the post-discount raw total up to moveEquivalentDeepTotal is labeled as
 * the Move-In/Move-Out minimum (equivalent Deep Cleaning) — never as an
 * "unreconciled difference."
 */
export function resolveAdminPricingBreakdown(input: {
  result: Partial<CalculationResult> | null | undefined;
  /** Persisted customer booking price (booking_orders.calculated_total). */
  customerBookingPrice?: number | null;
}): AdminPricingBreakdown {
  const result = input.result;
  if (!result || typeof result.calculatedTotal !== "number") {
    return {
      lines: [],
      internalCalculatedTotal: null,
      customerBookingPrice: input.customerBookingPrice ?? null,
      displayedPriceAdjustment: null,
      missingSnapshot: true,
    };
  }

  const lines: AdminPricingBreakdownLine[] = [];
  const push = (line: AdminPricingBreakdownLine) => {
    if (!Number.isFinite(line.amount)) return;
    // Skip zero-amount noise except explicit info totals we always want.
    if (line.amount === 0 && line.sign !== "info" && line.key !== "amount_to_collect_zero") return;
    lines.push(line);
  };

  if (typeof result.basePrice === "number") {
    push({ key: "base_price", label: "Base cleaning price", amount: result.basePrice, sign: "add" });
  }

  if (typeof result.roomAdjustments === "number" && result.roomAdjustments !== 0) {
    push({
      key: "room_adjustments",
      label: "Bedroom and bathroom adjustments",
      amount: result.roomAdjustments,
      sign: "add",
    });
  }

  if (typeof result.specialRoomChargesTotal === "number" && result.specialRoomChargesTotal !== 0) {
    push({
      key: "special_rooms",
      label: "Special rooms",
      amount: result.specialRoomChargesTotal,
      sign: "add",
    });
  }

  const squareFootageAdjustment = deriveSquareFootageAdjustment(result);
  if (squareFootageAdjustment != null && squareFootageAdjustment !== 0) {
    push({
      key: "square_footage",
      label: "Square-footage adjustment",
      amount: squareFootageAdjustment,
      sign: "add",
    });
  }

  const conditionAdjustment = deriveConditionAdjustment(result, squareFootageAdjustment);
  if (conditionAdjustment != null && conditionAdjustment !== 0) {
    push({
      key: "condition",
      label: "Condition adjustment",
      amount: conditionAdjustment,
      sign: "add",
    });
  }

  if (typeof result.suppliesEquipmentCharge === "number" && result.suppliesEquipmentCharge !== 0) {
    push({
      key: "supplies",
      label: "Supplies and equipment",
      amount: result.suppliesEquipmentCharge,
      sign: "add",
    });
  }

  if (typeof result.travelCharge === "number" && result.travelCharge !== 0) {
    push({
      key: "travel",
      label: "Travel",
      amount: result.travelCharge,
      sign: "add",
    });
  }

  const addOnsTotal =
    (typeof result.pricedAddOnsTotal === "number" ? result.pricedAddOnsTotal : 0) +
    (typeof result.quantifiedAddOnsTotal === "number" ? result.quantifiedAddOnsTotal : 0) +
    (typeof result.outdoorChargesTotal === "number" ? result.outdoorChargesTotal : 0);
  if (addOnsTotal !== 0) {
    push({ key: "add_ons", label: "Add-ons", amount: roundToCents(addOnsTotal), sign: "add" });
  }

  if (typeof result.preDiscountTotal === "number") {
    push({
      key: "pre_discount_total",
      label: "Pre-discount total",
      amount: result.preDiscountTotal,
      sign: "info",
    });
  }

  if (typeof result.firstCleaningDiscount === "number" && result.firstCleaningDiscount > 0) {
    const pct =
      typeof result.activeFirstCleaningOfferPercent === "number"
        ? ` (${result.activeFirstCleaningOfferPercent}%)`
        : "";
    push({
      key: "first_cleaning_discount",
      label: `First-cleaning discount${pct}`,
      amount: result.firstCleaningDiscount,
      sign: "subtract",
    });
  }

  if (typeof result.recurringAdjustment === "number" && result.recurringAdjustment > 0) {
    push({
      key: "recurring_discount",
      label: "Recurring-cycle discount",
      amount: result.recurringAdjustment,
      sign: "subtract",
    });
  }

  if (typeof result.packageDiscount === "number" && result.packageDiscount > 0) {
    push({
      key: "package_discount",
      label: "Prepaid package discount",
      amount: result.packageDiscount,
      sign: "subtract",
    });
  }

  // Move floor — only when the saved snapshot says the equivalent-Deep floor
  // raised the total. Amount = moveEquivalentDeepTotal − post-discount raw.
  const moveFloorAmount = deriveMoveFloorAmount(result);
  if (moveFloorAmount != null && moveFloorAmount > 0 && result.moveFloorApplied === true) {
    push({
      key: "move_floor",
      label: "Move-In/Move-Out minimum (equivalent Deep Cleaning)",
      amount: moveFloorAmount,
      sign: "add",
    });
  }

  if (
    result.movePackageLevel === "complete" &&
    typeof result.moveCompleteUpgrade === "number" &&
    result.moveCompleteUpgrade > 0
  ) {
    push({
      key: "complete_upgrade",
      label: "Complete service level",
      amount: result.moveCompleteUpgrade,
      sign: "add",
    });
  }

  const internalCalculatedTotal = result.calculatedTotal;
  push({
    key: "internal_calculated_total",
    label: "Internal calculated total",
    amount: internalCalculatedTotal,
    sign: "info",
  });

  const customerBookingPrice =
    input.customerBookingPrice ??
    (result.range != null || typeof result.calculatedTotal === "number"
      ? resolveCustomerBookingPrice(result as CalculationResult)
      : null);

  const displayedPriceAdjustment =
    customerBookingPrice != null
      ? roundToCents(customerBookingPrice - internalCalculatedTotal)
      : null;

  if (displayedPriceAdjustment != null && displayedPriceAdjustment !== 0) {
    push({
      key: "displayed_price_adjustment",
      label: "Displayed price adjustment",
      amount: Math.abs(displayedPriceAdjustment),
      sign: displayedPriceAdjustment > 0 ? "add" : "subtract",
    });
  }

  if (customerBookingPrice != null) {
    push({
      key: "customer_booking_price",
      label: "Customer booking price",
      amount: customerBookingPrice,
      sign: "info",
    });
  }

  return {
    lines,
    internalCalculatedTotal,
    customerBookingPrice,
    displayedPriceAdjustment,
    missingSnapshot: false,
  };
}

/**
 * squareFootageSurcharge is not persisted on CalculationResult — recover it
 * from the saved algebra when all inputs are present:
 * cleaningSubtotal = (base + rooms + special + sqft) × conditionMultiplier
 */
function deriveSquareFootageAdjustment(result: Partial<CalculationResult>): number | null {
  if (
    typeof result.cleaningSubtotal !== "number" ||
    typeof result.conditionMultiplier !== "number" ||
    result.conditionMultiplier === 0 ||
    typeof result.basePrice !== "number" ||
    typeof result.roomAdjustments !== "number"
  ) {
    return null;
  }
  const special = typeof result.specialRoomChargesTotal === "number" ? result.specialRoomChargesTotal : 0;
  const preCondition = result.cleaningSubtotal / result.conditionMultiplier;
  const surcharge = roundToCents(preCondition - result.basePrice - result.roomAdjustments - special);
  return surcharge;
}

function deriveConditionAdjustment(
  result: Partial<CalculationResult>,
  squareFootageAdjustment: number | null
): number | null {
  if (
    typeof result.cleaningSubtotal !== "number" ||
    typeof result.conditionMultiplier !== "number" ||
    typeof result.basePrice !== "number" ||
    typeof result.roomAdjustments !== "number"
  ) {
    return null;
  }
  if (result.conditionMultiplier === 1) return 0;
  const special = typeof result.specialRoomChargesTotal === "number" ? result.specialRoomChargesTotal : 0;
  const sqft = squareFootageAdjustment ?? 0;
  const preCondition = result.basePrice + result.roomAdjustments + special + sqft;
  return roundToCents(result.cleaningSubtotal - preCondition);
}

/**
 * Move floor lift from the post-discount raw total up to moveEquivalentDeepTotal.
 * Mirrors calculate-estimate.ts: raw = max(preDiscount − discounts, deep).
 */
export function deriveMoveFloorAmount(result: Partial<CalculationResult>): number | null {
  if (result.moveFloorApplied !== true) return null;
  if (typeof result.moveEquivalentDeepTotal !== "number") return null;
  if (typeof result.preDiscountTotal !== "number") return null;

  const first = typeof result.firstCleaningDiscount === "number" ? result.firstCleaningDiscount : 0;
  const recurring = typeof result.recurringAdjustment === "number" ? result.recurringAdjustment : 0;
  const pkg = typeof result.packageDiscount === "number" ? result.packageDiscount : 0;
  const postDiscount = Math.max(0, result.preDiscountTotal - first - recurring - pkg);
  const lift = roundToCents(result.moveEquivalentDeepTotal - postDiscount);
  return lift > 0 ? lift : 0;
}

function formatPlainMoney(amount: number): string {
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
}

/** Frequency ids used when labeling recurring schedules. */
export type RecurringFrequency = Extract<FrequencyId, "weekly" | "biweekly" | "every_4_weeks">;
