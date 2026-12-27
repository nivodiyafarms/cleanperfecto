import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import { resolveCustomerBookingPrice } from "@/lib/pricing/customer-booking-price";
import type {
  AddOnId,
  CalculationInput,
  CalculationResult,
  FrequencyId,
  MovePackageLevel,
  OutdoorSelection,
  QuantifiedAddOnSelection,
  SpecialRoomId,
} from "@/lib/pricing/types";
import {
  INVALID_OFFER_CLOCK_MESSAGE,
  OFFER_REFRESH_REQUIRED_MESSAGE,
  resolveQuoteOfferAsOf,
  type ResolveQuoteOfferResult,
} from "./resolve-quote-offer-as-of";

export const REVISED_ESTIMATE_ACCEPTANCE_REQUIRED_MESSAGE =
  "Your cleaning details changed the estimate from the amount on your saved quote. Please review the revised estimate and confirm it before checkout — we will never silently replace your quoted amount.";

export const OUTDOOR_EXTRAS_NOT_AVAILABLE_ON_PREPAID_MESSAGE =
  "Outdoor extras aren't available with prepaid packages. Remove them or choose pay-per-cleaning.";

export type BookingCheckoutPricingFailureReason =
  | "invalid_offer_clock"
  | "december_booking_deadline_passed"
  | "december_booking_window_not_open"
  | "newyear_offer_not_active"
  | "revised_estimate_acceptance_required"
  | "insufficient_snapshot"
  | "outdoor_extras_not_available_on_prepaid";

/** True when the quote carries porch/patio/garage (or related outdoor) extras that packages cannot price. */
export function outdoorSelectionBlocksPrepaidPackage(selection: OutdoorSelection | undefined | null): boolean {
  if (!selection) return false;
  return (
    selection.porchSqFt !== undefined ||
    selection.patioSqFt !== undefined ||
    selection.garageCars !== undefined ||
    selection.trio !== undefined ||
    selection.oilDegreaseAffectedBays !== undefined ||
    selection.algaeMildewTreatmentSize !== undefined
  );
}

export type BookingCheckoutPricingSource = "saved_snapshot" | "revised_estimate";

export type BookingCheckoutPricingResult =
  | {
      ok: true;
      source: BookingCheckoutPricingSource;
      calculationInput: CalculationInput;
      result: CalculationResult;
      lockedOfferPercent: number | null;
      offerResolved: Extract<ResolveQuoteOfferResult, { ok: true }>;
      /** Customer-facing booking amount (range upper / calculatedTotal). */
      customerBookingPrice: number;
    }
  | {
      ok: false;
      reason: BookingCheckoutPricingFailureReason;
      message: string;
    };

export interface NormalCheckoutSelection {
  frequency: FrequencyId;
  addOnIds: AddOnId[];
  specialRooms?: SpecialRoomId[];
  movePackageLevel?: MovePackageLevel;
  outdoorSelection?: OutdoorSelection;
  quantifiedAddOns?: QuantifiedAddOnSelection[];
  /** Required when the checkout path produces a revised estimate. */
  revisedEstimateAccepted?: boolean;
}

function sortedCopy<T extends string>(ids: T[] | undefined): T[] {
  return [...(ids ?? [])].map((id) => id).sort();
}

function sameIdList(a: string[] | undefined, b: string[] | undefined): boolean {
  const left = sortedCopy(a ?? []);
  const right = sortedCopy(b ?? []);
  if (left.length !== right.length) return false;
  return left.every((id, index) => id === right[index]);
}

function sameQuantified(
  a: QuantifiedAddOnSelection[] | undefined,
  b: QuantifiedAddOnSelection[] | undefined
): boolean {
  const normalize = (list: QuantifiedAddOnSelection[] | undefined) =>
    [...(list ?? [])]
      .map((entry) => ({ id: entry.id, quantity: entry.quantity }))
      .sort((x, y) => x.id.localeCompare(y.id));
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

function sameOutdoor(a: OutdoorSelection | undefined, b: OutdoorSelection | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * True when the booking selection matches the saved quote's priced scope
 * (frequency + customization) and live first-cleaning eligibility still
 * matches whether the saved snapshot actually applied a first-cleaning offer.
 */
export function isUnchangedNormalBookingSelection(
  quoteInput: CalculationInput,
  snapshotResult: CalculationResult,
  selection: NormalCheckoutSelection,
  firstCleaningEligible: boolean
): boolean {
  if (quoteInput.frequency !== selection.frequency) return false;
  if (quoteInput.isPrepaidPackage) return false;
  if (!sameIdList(quoteInput.addOnIds, selection.addOnIds)) return false;
  if (!sameIdList(quoteInput.specialRooms, selection.specialRooms)) return false;
  {
    const quoteLevel = quoteInput.movePackageLevel ?? "basic";
    const selectedLevel = selection.movePackageLevel ?? quoteInput.movePackageLevel ?? "basic";
    if (quoteLevel !== selectedLevel) return false;
  }
  if (!sameOutdoor(quoteInput.outdoorSelection, selection.outdoorSelection)) return false;
  if (!sameQuantified(quoteInput.quantifiedAddOns, selection.quantifiedAddOns)) return false;

  const savedOfferApplied =
    snapshotResult.discountProgram === "first_cleaning" ||
    (typeof snapshotResult.firstCleaningDiscount === "number" && snapshotResult.firstCleaningDiscount > 0);

  // Eligibility flip that would change offer dollars is not "unchanged."
  if (savedOfferApplied !== firstCleaningEligible) {
    // saved offer + still eligible → ok; no saved offer + still ineligible → ok
    // saved offer + now ineligible → changed; no saved offer + now eligible → still ok to keep saved (no silent upgrade)
    if (savedOfferApplied && !firstCleaningEligible) return false;
  }

  return true;
}

/**
 * Snapshot has enough validated server-saved amounts to book without
 * reconstructing historical pricing through calculateEstimate.
 */
export function isPricingSnapshotSufficient(result: CalculationResult | null | undefined): boolean {
  if (!result) return false;
  if (result.estimateType !== "instant-range") return false;
  if (typeof result.calculatedTotal !== "number" || !Number.isFinite(result.calculatedTotal)) return false;
  if (result.range) {
    if (typeof result.range.lower !== "number" || !Number.isFinite(result.range.lower)) return false;
    if (typeof result.range.upper !== "number" || !Number.isFinite(result.range.upper)) return false;
  }
  const offerApplied =
    result.discountProgram === "first_cleaning" ||
    (typeof result.firstCleaningDiscount === "number" && result.firstCleaningDiscount > 0);
  if (offerApplied) {
    const explicitPercent =
      typeof result.activeFirstCleaningOfferPercent === "number" &&
      Number.isFinite(result.activeFirstCleaningOfferPercent) &&
      result.activeFirstCleaningOfferPercent > 0;
    const sufficientAmounts =
      typeof result.firstCleaningDiscount === "number" &&
      result.firstCleaningDiscount > 0 &&
      typeof result.cleaningSubtotal === "number" &&
      result.cleaningSubtotal > 0;
    if (!explicitPercent && !sufficientAmounts) return false;
  }
  return true;
}

export interface ResolveNormalBookingCheckoutPricingParams {
  baseInput: CalculationInput;
  snapshotResult: CalculationResult;
  quoteCreatedAt?: string | null;
  selection: NormalCheckoutSelection;
  firstCleaningEligible: boolean;
  bookingNow?: Date;
}

/**
 * Gap 1: unchanged quotes book the validated server-saved pricing breakdown
 * and agreed amount. Customized scope, eligibility loss, or an insufficient
 * snapshot produces a clearly identified revised estimate that requires
 * acceptance — never a silent replacement via CANONICAL_AS_OF recalculation.
 */
export function resolveNormalBookingCheckoutPricing(
  params: ResolveNormalBookingCheckoutPricingParams
): BookingCheckoutPricingResult {
  const bookingNow = params.bookingNow ?? new Date();
  const offerResolved = resolveQuoteOfferAsOf(params.baseInput, {
    snapshotResult: params.snapshotResult,
    quoteCreatedAt: params.quoteCreatedAt,
    bookingNow,
  });
  if (!offerResolved.ok) {
    return {
      ok: false,
      reason: offerResolved.reason,
      message: offerResolved.message,
    };
  }

  const unchanged = isUnchangedNormalBookingSelection(
    params.baseInput,
    params.snapshotResult,
    params.selection,
    params.firstCleaningEligible
  );

  if (unchanged && isPricingSnapshotSufficient(params.snapshotResult)) {
    return {
      ok: true,
      source: "saved_snapshot",
      calculationInput: {
        ...params.baseInput,
        frequency: params.selection.frequency,
        isPrepaidPackage: false,
        visitCount: 1,
        addOnIds: params.selection.addOnIds,
        specialRooms: params.selection.specialRooms,
        movePackageLevel: params.selection.movePackageLevel,
        outdoorSelection: params.selection.outdoorSelection,
        quantifiedAddOns: params.selection.quantifiedAddOns,
        visitAddOns: undefined,
        firstCleaningEligible: params.firstCleaningEligible,
        asOf: offerResolved.asOf,
        lockedFirstCleaningOfferPercent: offerResolved.lockedOfferPercent,
      },
      result: params.snapshotResult,
      lockedOfferPercent: offerResolved.lockedOfferPercent,
      offerResolved,
      customerBookingPrice: resolveCustomerBookingPrice(params.snapshotResult),
    };
  }

  // Revised estimate path — recalculate with the locked percent (never a
  // fabricated canonical asOf driving dollars for an unchanged quote).
  if (!params.selection.revisedEstimateAccepted) {
    return {
      ok: false,
      reason: "revised_estimate_acceptance_required",
      message: REVISED_ESTIMATE_ACCEPTANCE_REQUIRED_MESSAGE,
    };
  }

  const calculationInput: CalculationInput = {
    ...params.baseInput,
    frequency: params.selection.frequency,
    isPrepaidPackage: false,
    visitCount: 1,
    addOnIds: params.selection.addOnIds,
    specialRooms: params.selection.specialRooms,
    movePackageLevel: params.selection.movePackageLevel,
    outdoorSelection: params.selection.outdoorSelection,
    quantifiedAddOns: params.selection.quantifiedAddOns,
    visitAddOns: undefined,
    firstCleaningEligible: params.firstCleaningEligible,
    asOf: offerResolved.asOf,
    lockedFirstCleaningOfferPercent: offerResolved.lockedOfferPercent,
  };
  const result = calculateEstimate(calculationInput);

  return {
    ok: true,
    source: "revised_estimate",
    calculationInput,
    result,
    lockedOfferPercent: offerResolved.lockedOfferPercent,
    offerResolved,
    customerBookingPrice: resolveCustomerBookingPrice(result),
  };
}

export interface ResolvePrepaidBookingCheckoutPricingParams {
  baseInput: CalculationInput;
  snapshotResult: CalculationResult;
  quoteCreatedAt?: string | null;
  frequency: "weekly" | "biweekly" | "every_4_weeks";
  firstCleaningEligible: boolean;
  revisedEstimateAccepted?: boolean;
  bookingNow?: Date;
  visitCount?: number;
}

/**
 * Prepaid packages are never the original one-visit quote snapshot — they
 * always produce a revised estimate and require acceptance before checkout.
 * Offer-window gates (including December) still apply via resolveQuoteOfferAsOf.
 */
export function resolvePrepaidBookingCheckoutPricing(
  params: ResolvePrepaidBookingCheckoutPricingParams
): BookingCheckoutPricingResult {
  // Packages zero outdoor charges in calculate-estimate — reject before checkout
  // so porch/patio/garage are never silently taken at $0.
  if (outdoorSelectionBlocksPrepaidPackage(params.baseInput.outdoorSelection)) {
    return {
      ok: false,
      reason: "outdoor_extras_not_available_on_prepaid",
      message: OUTDOOR_EXTRAS_NOT_AVAILABLE_ON_PREPAID_MESSAGE,
    };
  }

  const bookingNow = params.bookingNow ?? new Date();
  const offerResolved = resolveQuoteOfferAsOf(params.baseInput, {
    snapshotResult: params.snapshotResult,
    quoteCreatedAt: params.quoteCreatedAt,
    bookingNow,
  });
  if (!offerResolved.ok) {
    return {
      ok: false,
      reason: offerResolved.reason,
      message: offerResolved.message,
    };
  }

  if (!params.revisedEstimateAccepted) {
    return {
      ok: false,
      reason: "revised_estimate_acceptance_required",
      message: REVISED_ESTIMATE_ACCEPTANCE_REQUIRED_MESSAGE,
    };
  }

  const visitCount = params.visitCount ?? 6;
  const calculationInput: CalculationInput = {
    ...params.baseInput,
    frequency: params.frequency,
    isPrepaidPackage: true,
    visitCount,
    addOnIds: [],
    visitAddOns: undefined,
    firstCleaningEligible: params.firstCleaningEligible,
    asOf: offerResolved.asOf,
    lockedFirstCleaningOfferPercent: offerResolved.lockedOfferPercent,
  };
  const result = calculateEstimate(calculationInput);

  return {
    ok: true,
    source: "revised_estimate",
    calculationInput,
    result,
    lockedOfferPercent: offerResolved.lockedOfferPercent,
    offerResolved,
    customerBookingPrice: result.prepaidPackageTotal ?? result.calculatedTotal,
  };
}

/** Map offer-resolution failures onto booking-page not-bookable reasons. */
export function offerFailureToNotBookableReason(
  reason: Extract<ResolveQuoteOfferResult, { ok: false }>["reason"]
): "offer_refresh_required" | "invalid_offer_clock" {
  if (reason === "invalid_offer_clock") return "invalid_offer_clock";
  return "offer_refresh_required";
}

export { INVALID_OFFER_CLOCK_MESSAGE, OFFER_REFRESH_REQUIRED_MESSAGE };
