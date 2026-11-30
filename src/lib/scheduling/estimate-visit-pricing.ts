import { PRICING_VERSION } from "@/lib/pricing/config";
import { roundToCents } from "@/lib/pricing/money";
import type { AddOnId, QuantifiedAddOnResult, QuantifiedAddOnSelection } from "@/lib/pricing/types";
import type { BookingRepository } from "@/lib/booking/repository";
import type { ServiceVisitPricingRow } from "./domain-types";
import { InvalidVisitStateError } from "./errors";
import type { SchedulingRepository } from "./repository";
import { classifyAddOns } from "@/lib/pricing/add-ons";
import {
  priceVisitQuantifiedAddOns,
  quantifiedResultsFromPricingSnapshot,
  quantifiedSelectionFromVisitSnapshot,
} from "./visit-quantified-add-ons";

export interface EstimateVisitPricingInput {
  serviceVisitId: string;
  /** Only priced (fixed/starting_at) add-on ids — a caller with manual-quote selections should exclude them here (see request-visit-add-ons.ts, which classifies before calling this). */
  addOnIds: AddOnId[];
  /**
   * This-visit total quantified extras (seats/windows). When omitted, keeps
   * whatever was already on the visit pricing snapshot, otherwise defaults to
   * the package/plan/booking included quantities (so Finalize & Send without
   * edits does not drop included sofa/windows).
   */
  quantifiedAddOns?: QuantifiedAddOnSelection[];
}

/**
 * Computes (and persists) the current price estimate for any real
 * service_visit that isn't fully covered by a prepaid package — both the
 * second-and-later visit of a recurring relationship AND the one
 * directly-booked visit of a one-time (non-recurring) booking.
 *
 * base_amount is NOT recomputed here via calculateEstimate() per visit —
 * it is always sourced from an already server-authoritative, previously
 * computed amount, never invented or re-derived by duplicated math:
 *   - Recurring visit (service_visits.recurring_schedule_id is set): the
 *     relationship's active recurring_scope_versions row (see
 *     propose-recurring-scope-change.ts, which IS where calculateEstimate()
 *     runs for that case).
 *   - Directly-booked one-time visit (no recurring_schedule_id, but a
 *     booking_order_id): the booking_orders row's own calculatedTotal,
 *     already produced by calculateEstimate() at booking time (see
 *     create-normal-booking-checkout.ts) and immutable since. Requires a
 *     BookingRepository to resolve.
 * This function only adds each visit's OWN add-on selection on top of that
 * base, via the same add-on catalog (classifyAddOns) every other pricing
 * path uses — never a second, duplicated add-on price list.
 *
 * Quantified extras (sofa/windows) use the same Add-ons/Extras path: included
 * package/plan/booking quantities are read from existing pricing_snapshot
 * JSON; this-visit totals are stored on service_visit_pricing.pricing_snapshot;
 * only the positive difference vs included is added to add_on_amount /
 * amount_due_from_customer (never rewrites the original package payment).
 *
 * For a package-linked visit (service_visits.prepaid_package_id is not
 * null), base_amount is 0 (covered by the package) and
 * amount_due_from_customer is add-ons only; otherwise (Pay Per Cleaning,
 * recurring or one-time), amount_due_from_customer is the full total.
 *
 * requires_customer_approval is ALWAYS false and price_status is ALWAYS
 * "estimated" here (owner-approved product decision, 2026-09-26): Pay Per
 * Cleaning no longer has a separate "approve this price change" step before
 * payment. The customer's own explicit Pay action on their Final Total (see
 * confirm-visit-pricing.ts/finalize-and-send.ts/confirm-final-total-and-pay.ts)
 * IS the authorization for whatever the final amount turns out to be —
 * whether unchanged, lower, or higher than any earlier estimate. The two
 * columns are retained on the row (never removed — no migration, preserves
 * history on any pre-existing row) but no longer computed as blocking
 * anything; previouslyApprovedAmount is likewise only ever read/passed
 * through unchanged below, purely as legacy/historical data, never compared
 * against totalAmount to gate anything.
 */
export async function estimateVisitPricing(
  repo: SchedulingRepository,
  input: EstimateVisitPricingInput,
  bookingRepo?: BookingRepository
): Promise<ServiceVisitPricingRow> {
  const visit = await repo.findServiceVisitById(input.serviceVisitId);
  if (!visit) {
    throw new InvalidVisitStateError(`service_visit ${input.serviceVisitId} not found`);
  }

  if (visit.status === "cancelled") {
    throw new InvalidVisitStateError(
      `service_visit ${input.serviceVisitId} is cancelled — add-ons can no longer be changed`
    );
  }

  const existing = await repo.findServiceVisitPricingByVisitId(input.serviceVisitId);

  if (visit.status === "completed" && existing?.priceStatus !== "revision_in_progress") {
    // service_visit_pricing's pricing/status columns are frozen by a BEFORE
    // UPDATE trigger once the visit is completed (historical pricing must
    // never be rewritten — see 20260824100400's migration comment). Refusing
    // here, at the point a NEW pending-approval state would otherwise be
    // created, is what actually prevents that trigger from ever being hit —
    // it also gives a clear, actionable message instead of a raw DB error.
    // The one exception: a visit mid "Revise & Resend Final Total" window
    // (price_status = 'revision_in_progress') is exactly where this function
    // is expected to recompute again — see start-visit-pricing-revision.ts.
    throw new InvalidVisitStateError(
      `service_visit ${input.serviceVisitId} has already completed — its pricing is frozen and can no longer be re-estimated`
    );
  }

  const isPackageVisit = visit.prepaidPackageId !== null;

  let baseAmount = 0;
  let baseProvenance: Record<string, unknown> = { baseSource: "package_covered" };
  let includedQuantified: QuantifiedAddOnResult[] = [];

  if (!isPackageVisit) {
    if (visit.recurringScheduleId) {
      const scopeVersion = await repo.findActiveRecurringScopeVersion(visit.recurringScheduleId);
      if (!scopeVersion || scopeVersion.approvedBaseAmount === null) {
        throw new InvalidVisitStateError(
          `recurring_schedule ${visit.recurringScheduleId} has no approved base scope/amount yet — propose and approve one (see propose-recurring-scope-change.ts) before estimating a Pay Per Cleaning visit's price`
        );
      }
      baseAmount = scopeVersion.approvedBaseAmount;
      baseProvenance = { baseSource: "recurring_scope_version", recurringScopeVersionId: scopeVersion.id };
      includedQuantified = quantifiedResultsFromPricingSnapshot(scopeVersion.pricingSnapshot);
    } else {
      if (!visit.bookingOrderId) {
        throw new InvalidVisitStateError(
          `service_visit ${input.serviceVisitId} has neither a recurring_schedule_id nor a booking_order_id — cannot determine base pricing`
        );
      }
      if (!bookingRepo) {
        throw new InvalidVisitStateError(
          `service_visit ${input.serviceVisitId} is a directly-booked (one-time) visit — estimateVisitPricing requires a BookingRepository to resolve its base price from booking_orders`
        );
      }
      const bookingOrder = await bookingRepo.findBookingOrderById(visit.bookingOrderId);
      if (!bookingOrder) {
        throw new InvalidVisitStateError(`booking_order ${visit.bookingOrderId} referenced by service_visit ${input.serviceVisitId} not found`);
      }
      baseAmount = bookingOrder.calculatedTotal;
      baseProvenance = {
        baseSource: "booking_order",
        bookingOrderId: bookingOrder.id,
        bookingOrderPricingVersion: bookingOrder.pricingVersion,
        bookingOrderPricingSnapshot: bookingOrder.pricingSnapshot,
      };
      includedQuantified = quantifiedResultsFromPricingSnapshot(bookingOrder.pricingSnapshot);
    }
  } else {
    // Package visit: inclusions live on the package's booking_orders.pricing_snapshot.
    includedQuantified = await resolvePackageIncludedQuantified(repo, bookingRepo, visit.prepaidPackageId!, visit.bookingOrderId);
  }

  const classified = classifyAddOns(input.addOnIds);
  const classicAddOnAmount = roundToCents(classified.pricedTotal);

  const thisVisitQuantified =
    input.quantifiedAddOns !== undefined
      ? input.quantifiedAddOns
      : existing
        ? quantifiedSelectionFromVisitSnapshot(existing.pricingSnapshot)
        : includedQuantified.map((entry) => ({ id: entry.id, quantity: entry.quantity }));

  const quantifiedPricing = priceVisitQuantifiedAddOns(thisVisitQuantified, includedQuantified);
  const addOnAmount = roundToCents(classicAddOnAmount + quantifiedPricing.extraAmount);

  // Legacy/historical field only — read and passed straight through
  // unchanged (never dropped), but no longer compared against totalAmount
  // to gate anything. See this function's own doc comment.
  const previouslyApprovedAmount = existing?.previouslyApprovedAmount ?? null;
  // Custom charges/discounts are never an input to this function — they are
  // mutated ONLY by addCustomPricingAdjustment/removeCustomPricingAdjustment
  // (each an atomic *_with_audit RPC), and this recompute always preserves
  // whatever is already persisted on the row, exactly like it preserves
  // nothing else about `existing` except previouslyApprovedAmount. Reading
  // them here (rather than requiring every caller — recurring auto-
  // scheduling, add-on requests, Finalize & Send — to thread them through)
  // means a custom adjustment can never be silently dropped by an unrelated
  // recompute that doesn't know about them.
  const customAdjustments = existing?.customAdjustments ?? [];
  const customChargeAmount = existing?.customChargeAmount ?? 0;
  const customDiscountAmount = existing?.customDiscountAmount ?? 0;

  // Never let a discount drive the payable amount below $0 — the
  // authoritative clamp (add_custom_pricing_adjustment_with_audit's own
  // guard is only a defensive backstop against the row's then-currently-
  // persisted amounts, not this freshly-resolved baseAmount).
  const totalAmount = roundToCents(Math.max(0, baseAmount + addOnAmount + customChargeAmount - customDiscountAmount));
  const amountDueFromCustomer = isPackageVisit
    ? roundToCents(Math.max(0, addOnAmount + customChargeAmount - customDiscountAmount))
    : totalAmount;

  // Mid-revision, the trigger only permits price_status to stay
  // 'revision_in_progress' or move to 'confirmed' (via confirmVisitPricing)
  // — never back to 'estimated', which would otherwise be rejected by
  // protect_service_visit_pricing_after_completion(). Every other path
  // keeps the original, unconditional "estimated" (never recomputed to
  // anything else here).
  const priceStatus = existing?.priceStatus === "revision_in_progress" ? "revision_in_progress" : "estimated";

  return repo.upsertServiceVisitPricing({
    serviceVisitId: input.serviceVisitId,
    pricingVersion: PRICING_VERSION,
    pricingSnapshot: {
      addOnIds: input.addOnIds,
      priced: classified.priced,
      quantifiedAddOns: quantifiedPricing.priced,
      quantifiedAddOnsTotal: quantifiedPricing.pricedTotal,
      includedQuantifiedAddOns: quantifiedPricing.included,
      quantifiedExtraAmount: quantifiedPricing.extraAmount,
      baseAmount,
      ...baseProvenance,
    },
    baseAmount,
    addOnIds: classified.priced.map((p) => p.id),
    addOnAmount,
    customAdjustments,
    customChargeAmount,
    customDiscountAmount,
    totalAmount,
    amountDueFromCustomer,
    priceStatus,
    revisionNumber: existing?.revisionNumber ?? 0,
    requiresCustomerApproval: false,
    previouslyApprovedAmount,
  });
}

async function resolvePackageIncludedQuantified(
  repo: SchedulingRepository,
  bookingRepo: BookingRepository | undefined,
  prepaidPackageId: string,
  visitBookingOrderId: string | null
): Promise<QuantifiedAddOnResult[]> {
  let bookingOrderId = visitBookingOrderId;
  if (!bookingOrderId) {
    const pkg = await repo.findPrepaidPackageById(prepaidPackageId);
    bookingOrderId = pkg?.bookingOrderId ?? null;
  }
  if (!bookingOrderId || !bookingRepo) return [];
  const bookingOrder = await bookingRepo.findBookingOrderById(bookingOrderId);
  if (!bookingOrder) return [];
  return quantifiedResultsFromPricingSnapshot(bookingOrder.pricingSnapshot);
}
