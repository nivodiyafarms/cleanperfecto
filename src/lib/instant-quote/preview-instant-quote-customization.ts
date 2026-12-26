"use server";

import { resolveQuoteOfferAsOf } from "@/lib/booking/resolve-quote-offer-as-of";
import { createSupabaseBookingRepository } from "@/lib/booking/supabase-booking-repository";
import { getQuoteForBooking } from "@/lib/booking/get-quote-for-booking";
import { extrasLinesFromSnapshot } from "@/lib/quote/extras-lines";
import { buildCalculationInput } from "./build-calculation-input";
import { calculateEstimateWithComparison } from "./estimate-with-comparison";
import { checkFirstCleaningEligibility } from "./first-cleaning-eligibility";
import { buildServiceAddressIdentity } from "./normalize-address";
import { normalizeEmail } from "./normalize-email";
import { normalizePhone } from "./normalize-phone";
import {
  mapToCustomizationPreviewResult,
  type InstantQuoteCustomizationPreviewResult,
} from "./preview-instant-quote-customization-result";
import { createSupabaseInstantQuoteRepository } from "./supabase-repository";
import type { InstantQuoteRawInput } from "./types";
import { LIGHT_CONDITION_RETIRED_MESSAGE } from "./submit-instant-quote";
import { validateInstantQuoteInput } from "./validate-input";

const GENERIC_ERROR_MESSAGE = "We couldn't update your estimate right now. Please try again.";

export interface PreviewInstantQuoteCustomizationOptions {
  /**
   * When set, preview prices with the same locked offer context checkout
   * uses (saved snapshot / December booking window). Required for
   * post-estimate customize ↔ checkout parity on a saved quote.
   */
  quoteId?: string;
  /**
   * When true, quoteId is required — saved-quote customization must share
   * checkout's pricing context. Live clock without quoteId is only allowed
   * for a genuinely new, unsaved estimate.
   */
  requireSavedQuoteContext?: boolean;
}

/**
 * A READ/CALCULATION preview only, for the post-estimate "Customize your
 * cleaning" step. Takes the customer's original raw selections plus their
 * updated add-on choices (addOnIds / visitAddOns — same
 * InstantQuoteRawInput shape the initial estimate used) and reruns the
 * real production pricing engine with server-authoritative eligibility.
 * Deliberately does NOT:
 *   - insert another quote_request (no repo.insertQuoteRequest call)
 *   - create or update a customer (no resolveCustomer/createCustomer/
 *     updateCustomerContact call — only the read-only eligibility check is
 *     used from the repository)
 *   - send any email
 *   - create a booking or payment
 * When `quoteId` is provided, offer evaluation uses the same
 * resolveQuoteOfferAsOf path as booking/checkout — never a live wall-clock
 * that could show 20% while checkout charges 25% (or the reverse).
 */
export async function previewInstantQuoteCustomization(
  rawInput: InstantQuoteRawInput,
  options: PreviewInstantQuoteCustomizationOptions = {}
): Promise<InstantQuoteCustomizationPreviewResult> {
  const validation = validateInstantQuoteInput(rawInput);
  if (!validation.valid) {
    return { success: false, stage: "validation", errors: validation.errors };
  }
  const validated = validation.value;

  // A genuinely new (unsaved) estimate can't use the retired "Light"
  // condition; previews tied to an existing saved quote still accept it so
  // historical Light quotes can edit extras.
  if (validated.condition === "light" && !options.quoteId && !options.requireSavedQuoteContext) {
    return { success: false, stage: "validation", errors: [LIGHT_CONDITION_RETIRED_MESSAGE] };
  }

  try {
    const repo = createSupabaseInstantQuoteRepository();

    const emailNormalized = validated.email ? normalizeEmail(validated.email) : null;
    const phoneNormalizeResult = validated.phone ? normalizePhone(validated.phone) : null;
    const phoneNormalized = phoneNormalizeResult?.valid ? phoneNormalizeResult.e164 : null;
    const serviceAddressIdentity = buildServiceAddressIdentity({
      zip: validated.serviceAddress.zip,
      line1: validated.serviceAddress.line1 ?? "",
      line2: validated.serviceAddress.line2 ?? undefined,
    });

    // Read-only: only checkFirstCleaningEligibility's repo methods are
    // used. No customer lookup/create/update happens in a preview.
    const eligibility = await checkFirstCleaningEligibility(
      { emailNormalized, phoneNormalized, serviceAddressIdentity },
      repo
    );

    if (options.requireSavedQuoteContext && !options.quoteId) {
      return {
        success: false,
        stage: "failed",
        message: "Please request a refreshed quote to update this estimate.",
      };
    }

    let asOf = new Date();
    let lockedFirstCleaningOfferPercent: number | null | undefined = undefined;
    if (options.quoteId) {
      const bookingRepo = createSupabaseBookingRepository();
      const quoteResult = await getQuoteForBooking(options.quoteId, bookingRepo);
      if (!quoteResult.ok) {
        return {
          success: false,
          stage: "failed",
          message: "Please request a refreshed quote to update this estimate.",
        };
      }
      const offerResolved = resolveQuoteOfferAsOf(quoteResult.quote.baseInput, {
        snapshotResult: quoteResult.quote.pricingSnapshotResult,
        quoteCreatedAt: quoteResult.quote.createdAt,
        bookingNow: new Date(),
      });
      if (!offerResolved.ok) {
        return { success: false, stage: "failed", message: offerResolved.message };
      }
      asOf = offerResolved.asOf;
      lockedFirstCleaningOfferPercent = offerResolved.lockedOfferPercent;
    }

    const calculationInput = {
      ...buildCalculationInput(validated, eligibility.eligible, asOf),
      ...(lockedFirstCleaningOfferPercent !== undefined
        ? { lockedFirstCleaningOfferPercent }
        : {}),
    };
    const estimate = calculateEstimateWithComparison(calculationInput);

    const preview = mapToCustomizationPreviewResult(estimate);
    if (preview.estimateType === "instant_range") {
      return { ...preview, extras: extrasLinesFromSnapshot({ input: calculationInput, result: estimate.result }) };
    }
    return preview;
  } catch (err) {
    console.error(
      `[instant-quote-preview] preview failed unexpectedly; message=${err instanceof Error ? err.message : "unknown"}`
    );
    return { success: false, stage: "failed", message: GENERIC_ERROR_MESSAGE };
  }
}
