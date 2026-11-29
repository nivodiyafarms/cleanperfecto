import { classifyAddOns } from "@/lib/pricing/add-ons";
import type { AddOnId, QuantifiedAddOnSelection } from "@/lib/pricing/types";
import type { BookingRepository } from "@/lib/booking/repository";
import type { ServiceVisitPricingRow } from "./domain-types";
import { estimateVisitPricing } from "./estimate-visit-pricing";
import { InvalidVisitStateError } from "./errors";
import type { SchedulingRepository } from "./repository";

export interface RequestVisitAddOnsInput {
  serviceVisitId: string;
  /** The customer's full desired selection for THIS visit only — replaces, never merges with, whatever was selected before (matches "one visit only by default," never multiplied across other visits). */
  addOnIds: AddOnId[];
  /** This-visit total sofa seats / windows (same meaning as Final Scope quantity controls). */
  quantifiedAddOns?: QuantifiedAddOnSelection[];
}

export interface RequestVisitAddOnsResult {
  pricing: ServiceVisitPricingRow;
  /** Add-ons the customer selected that are manual-quote only (e.g. Boxing & Packing) — excluded from pricing.addOnIds/addOnAmount entirely; never auto-priced. Surface these separately as "we'll follow up with a quote." */
  manualQuoteAddOnIds: AddOnId[];
}

/**
 * Customer requests extras for one specific, still-eligible (not
 * completed/cancelled) future cleaning — server-authoritative pricing via
 * the existing add-on catalog (src/lib/pricing/add-ons.ts), never a second
 * price list and never free-text pricing. Manual-quote add-ons are split
 * out and never folded into the priced total, preserving the existing rule
 * that a manual-quote add-on stays manual-quote everywhere in this system.
 * Quantified sofa/windows use the same path; package/plan inclusions are
 * not re-charged — only the approved this-visit difference is due.
 */
export async function requestVisitAddOns(
  repo: SchedulingRepository,
  input: RequestVisitAddOnsInput,
  bookingRepo?: BookingRepository
): Promise<RequestVisitAddOnsResult> {
  const visit = await repo.findServiceVisitById(input.serviceVisitId);
  if (!visit) {
    throw new InvalidVisitStateError(`service_visit ${input.serviceVisitId} not found`);
  }
  if (visit.status === "completed" || visit.status === "cancelled") {
    throw new InvalidVisitStateError(
      `service_visit ${input.serviceVisitId} is ${visit.status} — add-ons can only be requested for an upcoming visit`
    );
  }

  const classified = classifyAddOns(input.addOnIds);
  const pricedIds = classified.priced.map((p) => p.id);

  const pricing = await estimateVisitPricing(
    repo,
    {
      serviceVisitId: input.serviceVisitId,
      addOnIds: pricedIds,
      quantifiedAddOns: input.quantifiedAddOns,
    },
    bookingRepo
  );

  return { pricing, manualQuoteAddOnIds: classified.manual.map((m) => m.id) };
}
