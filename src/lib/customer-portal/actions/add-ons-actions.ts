"use server";

import { revalidatePath } from "next/cache";
import { actionError, actionOk, type ActionResult } from "@/lib/admin/actions/types";
import { createSupabaseBookingRepository } from "@/lib/booking/supabase-booking-repository";
import type { AddOnId } from "@/lib/pricing/types";
import { InvalidVisitStateError } from "@/lib/scheduling/errors";
import { requestVisitAddOns } from "@/lib/scheduling/request-visit-add-ons";
import { createSupabaseSchedulingRepository } from "@/lib/scheduling/supabase-scheduling-repository";
import { parseQuantifiedAddOnsFromFormData } from "@/lib/scheduling/visit-quantified-add-ons";
import { requireCustomer } from "@/lib/customer-portal/require-customer";
import { assertVisitBelongsToCustomer, CustomerOwnershipError } from "@/lib/customer-portal/ownership";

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

  const serviceVisitId = String(formData.get("serviceVisitId") ?? "");
  const addOnIds = formData.getAll("addOnIds").map(String) as AddOnId[];
  if (!serviceVisitId) {
    return actionError("Missing visit id.");
  }

  const quantifiedParsed = parseQuantifiedAddOnsFromFormData(formData);
  if (!quantifiedParsed.ok) {
    return actionError(quantifiedParsed.errors[0] ?? "Invalid sofa/window quantities.");
  }
  // Empty quantified fields mean "leave this-visit sofa/windows as-is"
  // (defaults / inclusions / prior portal edit). A positive quantity is an
  // explicit this-visit total. Admin Final Scope can set exact totals including zero.
  const quantifiedAddOns = quantifiedParsed.value.length > 0 ? quantifiedParsed.value : undefined;

  try {
    await assertVisitBelongsToCustomer(repo, serviceVisitId, session.customerId);
    const result = await requestVisitAddOns(
      repo,
      { serviceVisitId, addOnIds, quantifiedAddOns },
      createSupabaseBookingRepository()
    );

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
