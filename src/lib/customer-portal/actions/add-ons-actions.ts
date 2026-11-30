"use server";

import { revalidatePath } from "next/cache";
import { actionError, actionOk, type ActionResult } from "@/lib/admin/actions/types";
import { createSupabaseBookingRepository } from "@/lib/booking/supabase-booking-repository";
import type { AddOnId, QuantifiedAddOnSelection } from "@/lib/pricing/types";
import type { BookingRepository } from "@/lib/booking/repository";
import { InvalidVisitStateError } from "@/lib/scheduling/errors";
import { requestVisitAddOns } from "@/lib/scheduling/request-visit-add-ons";
import type { SchedulingRepository } from "@/lib/scheduling/repository";
import { createSupabaseSchedulingRepository } from "@/lib/scheduling/supabase-scheduling-repository";
import {
  mergeQuantifiedAddOnsFromFormSubmission,
  parseQuantifiedAddOnsFromFormData,
  quantifiedResultsFromPricingSnapshot,
  quantifiedSelectionFromVisitSnapshot,
} from "@/lib/scheduling/visit-quantified-add-ons";
import { requireCustomer } from "@/lib/customer-portal/require-customer";
import { assertVisitBelongsToCustomer, CustomerOwnershipError } from "@/lib/customer-portal/ownership";

async function resolvePriorQuantifiedSelection(
  repo: SchedulingRepository,
  bookingRepo: BookingRepository,
  serviceVisitId: string
): Promise<QuantifiedAddOnSelection[]> {
  const existing = await repo.findServiceVisitPricingByVisitId(serviceVisitId);
  // Once a visit pricing row exists, its this-visit snapshot is authoritative
  // — including an explicit quantity 0 override after the customer cleared
  // that quantified id for this visit.
  if (existing) {
    return quantifiedSelectionFromVisitSnapshot(existing.pricingSnapshot);
  }

  const visit = await repo.findServiceVisitById(serviceVisitId);
  if (!visit) return [];

  if (visit.prepaidPackageId) {
    let bookingOrderId = visit.bookingOrderId;
    if (!bookingOrderId) {
      const pkg = await repo.findPrepaidPackageById(visit.prepaidPackageId);
      bookingOrderId = pkg?.bookingOrderId ?? null;
    }
    if (bookingOrderId) {
      const bookingOrder = await bookingRepo.findBookingOrderById(bookingOrderId);
      return quantifiedResultsFromPricingSnapshot(bookingOrder?.pricingSnapshot).map((entry) => ({
        id: entry.id,
        quantity: entry.quantity,
      }));
    }
    return [];
  }

  if (visit.recurringScheduleId) {
    const scope = await repo.findActiveRecurringScopeVersion(visit.recurringScheduleId);
    return quantifiedResultsFromPricingSnapshot(scope?.pricingSnapshot).map((entry) => ({
      id: entry.id,
      quantity: entry.quantity,
    }));
  }

  if (visit.bookingOrderId) {
    const bookingOrder = await bookingRepo.findBookingOrderById(visit.bookingOrderId);
    return quantifiedResultsFromPricingSnapshot(bookingOrder?.pricingSnapshot).map((entry) => ({
      id: entry.id,
      quantity: entry.quantity,
    }));
  }

  return [];
}

/**
 * Customer adds extras to ONE eligible upcoming visit only — server-
 * authoritative pricing via the existing add-on catalog, never a second
 * price list. Manual-quote add-ons never become auto-priced; they're
 * surfaced back to the caller as "needs a manual quote" instead.
 * Sofa/windows use the same extras form (total seats/windows for this visit).
 */
export async function requestVisitAddOnsAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const session = await requireCustomer();
  const repo = createSupabaseSchedulingRepository();
  const bookingRepo = createSupabaseBookingRepository();

  const serviceVisitId = String(formData.get("serviceVisitId") ?? "");
  const addOnIds = formData.getAll("addOnIds").map(String) as AddOnId[];
  if (!serviceVisitId) {
    return actionError("Missing visit id.");
  }

  const quantifiedParsed = parseQuantifiedAddOnsFromFormData(formData);
  if (!quantifiedParsed.ok) {
    return actionError(quantifiedParsed.errors[0] ?? "Invalid sofa/window quantities.");
  }

  try {
    await assertVisitBelongsToCustomer(repo, serviceVisitId, session.customerId);

    // Explicit 0 = durable this-visit override (quantity 0). Omitted fields keep
    // prior this-visit values (including a prior 0). No quantified_* fields at
    // all → undefined (estimate keeps prior / inclusions).
    const prior = await resolvePriorQuantifiedSelection(repo, bookingRepo, serviceVisitId);
    const quantifiedAddOns = mergeQuantifiedAddOnsFromFormSubmission(prior, quantifiedParsed);

    const result = await requestVisitAddOns(repo, { serviceVisitId, addOnIds, quantifiedAddOns }, bookingRepo);

    revalidatePath("/my");
    revalidatePath("/my/cleanings");

    if (result.manualQuoteAddOnIds.length > 0) {
      return actionOk(
        `Updated — $${result.pricing.addOnAmount.toFixed(2)} in extras added. ${result.manualQuoteAddOnIds.length} selection(s) need a manual quote and will be followed up on separately.`
      );
    }
    return actionOk(`Updated — $${result.pricing.addOnAmount.toFixed(2)} in extras added.`);
  } catch (error) {
    if (error instanceof CustomerOwnershipError || error instanceof InvalidVisitStateError) {
      return actionError(error.message);
    }
    throw error;
  }
}
