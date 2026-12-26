import { ADD_ON_CATALOG } from "@/lib/pricing/add-ons";
import { roundToCents } from "@/lib/pricing/money";
import type { AddOnId, CalculationInput, CalculationResult, ManualQuoteAddOnResult, PricedAddOnResult, QuantifiedAddOnResult } from "@/lib/pricing/types";
import type { AgreedQuoteCustomAddOn } from "./agreed-quote-addons";

/**
 * Distinct from the real engine's PRICING_VERSION (src/lib/pricing/config.ts)
 * so every admin-priced row is trivially filterable later — no new column
 * or JSON marker key is needed to tell an agreed quote apart from an
 * ordinary instant quote.
 */
export const MANUAL_PRICING_VERSION = "manual-agreed-v1";

export interface ManualPricingSnapshotInput {
  calculationInput: CalculationInput;
  /** The admin's exact negotiated figure — must be > 0. For a prepaid package, this is the full package total (not a per-visit amount). */
  agreedTotal: number;
  /** Add-ons the admin records as part of the agreed scope — informational only, never individually priced (see manualQuoteAddOns below). */
  scopeAddOnIds: AddOnId[];
  asOf: Date;
  /**
   * When present, add-ons are priced ON TOP of agreedTotal (the visit-review
   * model): agreedTotal is the negotiated service price and the customer
   * total = agreedTotal + priced + quantified + custom add-ons.
   */
  additiveAddOns?: {
    pricedAddOns: { id: string; label: string; amount: number }[];
    quantifiedAddOns: { id: string; label: string; amount: number; quantity?: number }[];
    customAddOns: AgreedQuoteCustomAddOn[];
  };
}

function toManualQuoteAddOns(ids: AddOnId[]): ManualQuoteAddOnResult[] {
  return ids.map((id) => ({ id, label: ADD_ON_CATALOG[id].label }));
}

/**
 * Builds a CalculationResult representing an admin-agreed price WITHOUT
 * running it through calculateEstimate — the defining property of an agreed
 * quote is that the price is preserved exactly as negotiated, never
 * recalculated or silently overridden. Every line item collapses into one
 * internally-consistent sum equal to agreedTotal, rather than a fabricated
 * decomposition, so any downstream code that reconstructs a subtotal from
 * parts never produces a number that disagrees with the headline total.
 *
 * Two invariants are REQUIRED, not stylistic: estimateType "instant-range"
 * and manualReviewRequired/manualReviewReasons empty — getQuoteForBooking's
 * bookability check rejects anything else, which would silently defeat this
 * entire feature. discountProgram is "none" because no discount rule
 * actually produced this number — attributing it to first_cleaning/
 * recurring_cycle/prepaid_package would misrepresent how the price was set.
 */
export function buildManualPricingSnapshot(input: ManualPricingSnapshotInput): CalculationResult {
  const { calculationInput, agreedTotal, scopeAddOnIds, asOf } = input;
  const isPrepaidPackage = calculationInput.isPrepaidPackage;
  const additive = input.additiveAddOns;
  const pricedAddOns: PricedAddOnResult[] = additive
    ? additive.pricedAddOns.map((l) => ({
        id: l.id as AddOnId,
        label: l.label,
        amount: l.amount,
        pricingKind: ADD_ON_CATALOG[l.id as AddOnId]?.kind === "starting_at" ? "starting_at" : "fixed",
      }))
    : [];
  const pricedAddOnsTotal = roundToCents(pricedAddOns.reduce((sum, l) => sum + l.amount, 0));
  const quantifiedAddOns: QuantifiedAddOnResult[] = additive
    ? additive.quantifiedAddOns.map((l) => ({ id: l.id as QuantifiedAddOnResult["id"], label: l.label, quantity: l.quantity ?? 1, amount: l.amount }))
    : [];
  const quantifiedAddOnsTotal = roundToCents(quantifiedAddOns.reduce((sum, l) => sum + l.amount, 0));
  // Custom "Other" charges have no catalog id, so they are folded into the
  // base price; their labels/prices live in pricing_snapshot.agreedQuote.
  const customAddOnsTotal = additive ? roundToCents(additive.customAddOns.reduce((sum, c) => sum + c.amount, 0)) : 0;
  const base = roundToCents(agreedTotal);
  const total = roundToCents(base + pricedAddOnsTotal + quantifiedAddOnsTotal + customAddOnsTotal);

  return {
    estimateType: "instant-range",
    pricingVersion: MANUAL_PRICING_VERSION,
    calculatedAt: asOf.toISOString(),

    propertyKind: calculationInput.propertyKind,
    cleaningType: calculationInput.cleaningType,
    condition: calculationInput.condition,
    sizeTier: calculationInput.sizeTier,

    basePrice: additive ? roundToCents(base + customAddOnsTotal) : total,

    roomAdjustments: 0,
    roomAdjustmentConfigured: true,

    specialRoomCharges: [],
    specialRoomChargesTotal: 0,
    specialRoomsConfigured: true,

    squareFootageMultiplier: 1,
    squareFootageConfigured: true,

    conditionMultiplier: 1,

    cleaningSubtotal: additive ? roundToCents(base + customAddOnsTotal) : total,

    frequency: calculationInput.frequency,
    visitCount: calculationInput.visitCount,
    discountProgram: "none",
    recurringAdjustment: 0,
    packageDiscount: 0,

    travelPercentage: null,
    travelCharge: 0,
    travelConfigured: true,

    suppliesEquipmentCharge: 0,
    suppliesEquipmentConfigured: true,

    pricedAddOns,
    pricedAddOnsTotal,
    manualQuoteAddOns: isPrepaidPackage || additive ? [] : toManualQuoteAddOns(scopeAddOnIds),

    packageAddOnsTotal: 0,
    packagePricedAddOns: [],
    packageManualQuoteAddOns: isPrepaidPackage && !additive ? toManualQuoteAddOns(scopeAddOnIds) : [],

    quantifiedAddOns,
    quantifiedAddOnsTotal,

    movePackageLevel: calculationInput.cleaningType === "move" ? (calculationInput.movePackageLevel ?? "basic") : null,
    moveDirection: calculationInput.cleaningType === "move" ? (calculationInput.moveDirection ?? null) : null,
    moveEquivalentDeepTotal: null,
    moveFloorApplied: null,
    moveCompleteUpgrade: null,
    moveCompleteUpgradeConfigured: null,
    includedByCompletePackage: [],
    completePackageRecommended: false,

    outdoorCharges: [],
    outdoorChargesTotal: 0,
    outdoorManualCharges: [],

    activeFirstCleaningOfferPercent: null,
    firstCleaningEligible: calculationInput.firstCleaningEligible,
    firstCleaningDiscount: 0,

    preDiscountTotal: total,
    calculatedTotal: total,

    hasStartingAtPricing: false,

    prepaidPackageTotal: isPrepaidPackage ? total : null,
    effectivePricePerVisit: isPrepaidPackage ? roundToCents(total / calculationInput.visitCount) : null,

    minimumServiceTotalApplied: false,

    range: { lower: total, upper: total },

    recommendedService: null,

    manualReviewRequired: false,
    manualReviewReasons: [],
  };
}
