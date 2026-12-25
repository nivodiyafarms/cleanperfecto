import { getActiveFirstCleaningOffer, isServiceEligibleForFirstCleaningOffer } from "@/lib/offers/first-cleaning-offer";
import {
  classifyAddOns,
  classifyQuantifiedAddOns,
  COMPLETE_MOVE_PACKAGE_ADD_ONS,
  splitCompletePackageAddOns,
} from "./add-ons";
import { BASE_PRICES, CONDITION_MULTIPLIERS, MINIMUM_SERVICE_TOTAL, MOVE_BASE_PRICE, PRICING_VERSION } from "./config";
import { chooseCleaningServiceDiscount } from "./discount-program";
import { buildEstimateRange } from "./estimate-range";
import { getMoveCompleteUpgrade, MOVE_COMPLETE_UPGRADE_CONFIG, type MoveCompleteUpgradeBand } from "./move-package";
import { roundToCents } from "./money";
import { classifyOutdoorSelection } from "./outdoor-add-ons";
import {
  getRoomAdjustment,
  getSpecialRoomCharges,
  ROOM_ADJUSTMENT_CONFIG,
  SPECIAL_ROOM_CONFIG,
  type RoomAdjustmentConfig,
  type SpecialRoomConfig,
} from "./room-adjustments";
import {
  AUTO_QUOTE_MAX_BATHROOMS,
  AUTO_QUOTE_MAX_BEDROOMS,
  AUTO_QUOTE_MAX_SQFT,
  getSquareFootageSurcharge,
  MAX_SQFT_SURCHARGE,
  resolveBathroomCount,
  resolveBedroomCount,
  resolveDefaultSquareFeet,
  sizeTierForBedrooms,
  SQUARE_FOOTAGE_CONFIG,
  type SquareFootageBand,
} from "./square-footage";
import { SIZE_TIER_BASELINE_ROOMS } from "./config";
import {
  AIRBNB_SUPPLIES_CONFIG,
  getAirbnbSuppliesCharge,
  getSuppliesEquipmentCharge,
  SUPPLIES_EQUIPMENT_CONFIG,
  type AirbnbSuppliesRule,
  type SuppliesEquipmentRule,
} from "./supplies-equipment";
import type {
  CalculationInput,
  CalculationResult,
  ManualQuoteAddOnResult,
  ManualReviewReasonCode,
  MovePackageLevel,
  RoomCounts,
} from "./types";
import { getZipTravelRule, ZIP_TRAVEL_CONFIG, type ZipTravelRule } from "./zip-travel";

/** Injectable config bundle — defaults to production config; tests override with isolated fixtures. */
export interface PricingConfigOverrides {
  zipTravelConfig?: ZipTravelRule[];
  suppliesEquipmentConfig?: SuppliesEquipmentRule[];
  airbnbSuppliesConfig?: AirbnbSuppliesRule[];
  squareFootageConfig?: SquareFootageBand[];
  roomAdjustmentConfig?: RoomAdjustmentConfig;
  specialRoomConfig?: SpecialRoomConfig;
  moveCompleteUpgradeConfig?: MoveCompleteUpgradeBand[];
  /** Test-only catalog overrides — proves unchanged quotes keep saved dollars when base prices change. */
  basePrices?: typeof BASE_PRICES;
  moveBasePrice?: number;
  /**
   * Internal: set while evaluating smaller bedroom counts for the monotonic
   * bedroom floor, so those evaluations don't recurse into the floor again.
   */
  skipBedroomMonotonicFloor?: boolean;
}

function manualReviewResult(
  input: CalculationInput,
  reasons: ManualReviewReasonCode[],
  recommendedService: CalculationResult["recommendedService"] = null
): CalculationResult {
  return {
    estimateType: "manual-review",
    pricingVersion: PRICING_VERSION,
    calculatedAt: input.asOf.toISOString(),
    propertyKind: input.propertyKind,
    cleaningType: input.cleaningType,
    condition: input.condition,
    sizeTier: input.sizeTier,
    basePrice: 0,
    roomAdjustments: 0,
    roomAdjustmentConfigured: true,
    specialRoomCharges: [],
    specialRoomChargesTotal: 0,
    specialRoomsConfigured: true,
    squareFootageMultiplier: 1,
    squareFootageConfigured: true,
    conditionMultiplier: 0,
    cleaningSubtotal: 0,
    frequency: input.frequency,
    visitCount: input.visitCount,
    discountProgram: "none",
    recurringAdjustment: 0,
    packageDiscount: 0,
    travelPercentage: null,
    travelCharge: 0,
    travelConfigured: true,
    suppliesEquipmentCharge: 0,
    suppliesEquipmentConfigured: true,
    pricedAddOns: [],
    pricedAddOnsTotal: 0,
    manualQuoteAddOns: [],
    packageAddOnsTotal: 0,
    packagePricedAddOns: [],
    packageManualQuoteAddOns: [],
    quantifiedAddOns: [],
    quantifiedAddOnsTotal: 0,
    movePackageLevel: null,
    moveDirection: null,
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
    firstCleaningEligible: input.firstCleaningEligible,
    firstCleaningDiscount: 0,
    preDiscountTotal: 0,
    calculatedTotal: 0,
    hasStartingAtPricing: false,
    prepaidPackageTotal: null,
    effectivePricePerVisit: null,
    minimumServiceTotalApplied: false,
    range: null,
    recommendedService,
    manualReviewRequired: true,
    manualReviewReasons: reasons,
  };
}

/**
 * Pure, deterministic pricing calculation. No React, no Supabase, no
 * network, no ambient clock — `input.asOf` drives every time-dependent
 * decision (matching src/lib/offers/first-cleaning-offer.ts's own pattern).
 * Same inputs always produce the same result.
 *
 * The client may collect inputs and render a provisional display, but this
 * function — called server-side — is always the authoritative calculation.
 * Nothing here accepts a client-submitted total, discount, or multiplier;
 * CalculationInput has no such fields, so there is nothing to override.
 */
export function calculateEstimate(
  input: CalculationInput,
  overrides: PricingConfigOverrides = {}
): CalculationResult {
  const result = calculateEstimateCore(input, overrides);
  if (overrides.skipBedroomMonotonicFloor) return result;
  return applyBedroomMonotonicFloor(input, overrides, result);
}

/**
 * Monotonic bedroom floor (finalized 2026-12-25): a home with more bedrooms
 * must never auto-quote cheaper than the same home (same bathrooms, square
 * footage, condition, service, and every other input) with fewer bedrooms.
 * FinalPrice(b) = max over i <= b of RawPrice(i). Smaller bedroom counts
 * that themselves need manual review are skipped (they have no automatic
 * price to compare against). When a smaller bedroom count wins, its full,
 * internally consistent breakdown is returned, keeping this quote's own
 * size tier label.
 */
function applyBedroomMonotonicFloor(
  input: CalculationInput,
  overrides: PricingConfigOverrides,
  result: CalculationResult
): CalculationResult {
  if (result.estimateType !== "instant-range" || input.propertyKind === "commercial") return result;
  const bedrooms = resolveBedroomCount(input.sizeTier, input.rooms);
  if (bedrooms <= 0) return result;

  const baseline = SIZE_TIER_BASELINE_ROOMS[input.sizeTier];
  const baseRooms: RoomCounts = input.rooms ?? {
    bedrooms,
    fullBathrooms: baseline.fullBathrooms,
    halfBathrooms: baseline.halfBathrooms,
  };

  let best = result;
  for (let i = Math.floor(bedrooms) - 1; i >= 0; i--) {
    const candidate = calculateEstimateCore(
      {
        ...input,
        sizeTier: sizeTierForBedrooms(i),
        // Keep "rooms not supplied" exactly as supplied, so room adjustments
        // stay identical to the original calculation.
        rooms: input.rooms ? { ...baseRooms, bedrooms: i } : undefined,
      },
      { ...overrides, skipBedroomMonotonicFloor: true }
    );
    if (candidate.estimateType !== "instant-range") continue;
    if (candidate.calculatedTotal > best.calculatedTotal + 1e-9) {
      best = { ...candidate, sizeTier: result.sizeTier };
    }
  }

  if (best === result) return result;

  // Enforce the floor on the displayed range bounds too.
  const range =
    best.range && result.range
      ? {
          lower: Math.max(best.range.lower, result.range.lower),
          upper: Math.max(best.range.upper, result.range.upper),
        }
      : best.range;
  return { ...best, range };
}

function calculateEstimateCore(
  input: CalculationInput,
  overrides: PricingConfigOverrides = {}
): CalculationResult {
  // Commercial properties are always manual quote — never a fabricated instant price.
  if (input.propertyKind === "commercial") {
    return manualReviewResult(input, ["COMMERCIAL_PROPERTY"]);
  }

  // Standard Cleaning has no Extensive tier — Deep Cleaning is required.
  if (input.cleaningType === "standard" && input.condition === "extensive") {
    return manualReviewResult(input, ["CONDITION_NOT_AVAILABLE_FOR_SERVICE"], "deep");
  }

  const conditionMultiplier = CONDITION_MULTIPLIERS[input.cleaningType][input.condition];
  if (conditionMultiplier === undefined) {
    // Defensive: every reachable (cleaningType, condition) pair besides
    // Standard+Extensive above has a configured multiplier today; this
    // guards against a future enum value being wired in without one.
    return manualReviewResult(input, ["CONDITION_NOT_AVAILABLE_FOR_SERVICE"]);
  }

  const basePrices = overrides.basePrices ?? BASE_PRICES;
  const moveBasePrice = overrides.moveBasePrice ?? MOVE_BASE_PRICE;
  const basePrice =
    input.cleaningType === "move" ? moveBasePrice : basePrices[input.cleaningType][input.sizeTier];

  const manualReviewReasons: ManualReviewReasonCode[] = [];

  const roomAdjustmentConfig = overrides.roomAdjustmentConfig ?? ROOM_ADJUSTMENT_CONFIG;
  const roomAdjustmentResult = getRoomAdjustment(
    input.cleaningType,
    input.sizeTier,
    input.rooms,
    roomAdjustmentConfig
  );
  const roomAdjustmentConfigured = roomAdjustmentResult.configured;
  const roomAdjustments = roomAdjustmentResult.configured ? roomAdjustmentResult.amount : 0;
  if (!roomAdjustmentResult.configured) {
    manualReviewReasons.push(roomAdjustmentResult.reason);
  }

  const specialRoomConfig = overrides.specialRoomConfig ?? SPECIAL_ROOM_CONFIG;
  const specialRoomResult = getSpecialRoomCharges(input.cleaningType, input.specialRooms, specialRoomConfig);
  const specialRoomsConfigured = specialRoomResult.configured;
  const specialRoomCharges = specialRoomResult.configured ? specialRoomResult.charges : [];
  const specialRoomChargesTotal = specialRoomResult.configured ? specialRoomResult.amount : 0;
  if (!specialRoomResult.configured) {
    manualReviewReasons.push(specialRoomResult.reason);
  }

  const squareFootageConfig = overrides.squareFootageConfig ?? SQUARE_FOOTAGE_CONFIG;

  // The old percentage square-footage multiplier is retired for new
  // calculations (always 1.00) — replaced by the fixed-dollar surcharge
  // below, so square footage is never charged twice. The field is kept so
  // saved snapshots and downstream readers keep their shape.
  const squareFootageMultiplier = 1;
  let squareFootageConfigured = true;
  let squareFootageSurcharge = 0;
  const bedrooms = resolveBedroomCount(input.sizeTier, input.rooms);

  if (input.squareFeet !== undefined) {
    if (!squareFootageConfig.some((entry) => entry.sizeTier === input.sizeTier)) {
      squareFootageConfigured = false;
      manualReviewReasons.push("SQUARE_FOOTAGE_NOT_CONFIGURED");
    } else if (input.squareFeet > AUTO_QUOTE_MAX_SQFT) {
      squareFootageConfigured = false;
      manualReviewReasons.push("SQUARE_FOOTAGE_BEYOND_CONFIGURED_LIMIT");
    } else {
      squareFootageSurcharge = getSquareFootageSurcharge(input.cleaningType, bedrooms, input.squareFeet);
      if (squareFootageSurcharge > MAX_SQFT_SURCHARGE[input.cleaningType] + 1e-9) {
        squareFootageConfigured = false;
        manualReviewReasons.push("SQUARE_FOOTAGE_SURCHARGE_ABOVE_LIMIT");
      }
    }
  }

  // Automatic-quote limits: larger homes route to a custom quote / manual
  // review rather than being silently capped.
  if (bedrooms > AUTO_QUOTE_MAX_BEDROOMS) {
    manualReviewReasons.push("BEDROOMS_ABOVE_AUTOMATIC_QUOTE_LIMIT");
  }
  if (resolveBathroomCount(input.sizeTier, input.rooms) > AUTO_QUOTE_MAX_BATHROOMS + 1e-9) {
    manualReviewReasons.push("BATHROOMS_ABOVE_AUTOMATIC_QUOTE_LIMIT");
  }

  const cleaningSubtotal =
    (basePrice + roomAdjustments + specialRoomChargesTotal + squareFootageSurcharge) * conditionMultiplier;

  // Locked percent (booking revised-estimate path) wins over the live asOf
  // lookup so checkout never fabricates a canonical mid-phase date just to
  // make the engine apply a saved offer. `null` locks "no offer."
  let activeFirstCleaningOfferPercent: number | null;
  if (input.lockedFirstCleaningOfferPercent !== undefined) {
    activeFirstCleaningOfferPercent =
      input.firstCleaningEligible && input.lockedFirstCleaningOfferPercent !== null
        ? input.lockedFirstCleaningOfferPercent
        : null;
  } else {
    const activeOffer = input.firstCleaningEligible ? getActiveFirstCleaningOffer(input.asOf) : null;
    // Service-type eligibility: all active offer phases apply to every cleaning
    // type; when no offer is active (at/after OFFER_ENDS_AT), none qualify.
    const serviceEligible = input.firstCleaningEligible
      ? isServiceEligibleForFirstCleaningOffer(input.asOf, input.cleaningType)
      : false;
    activeFirstCleaningOfferPercent = serviceEligible && activeOffer ? activeOffer.percent : null;
  }

  const discountSelection = chooseCleaningServiceDiscount({
    cleaningSubtotal,
    frequency: input.frequency,
    isPrepaidPackage: input.isPrepaidPackage,
    visitCount: input.visitCount,
    activeFirstCleaningOfferPercent,
    cleaningType: input.cleaningType,
  });
  const discountProgram = discountSelection.discountProgram;
  let recurringAdjustment = discountSelection.recurringAdjustment;
  let packageDiscount = discountSelection.packageDiscount;
  let firstCleaningDiscount = discountSelection.firstCleaningDiscount;

  const zipTravelConfig = overrides.zipTravelConfig ?? ZIP_TRAVEL_CONFIG;
  const travelResult = getZipTravelRule(input.zip, zipTravelConfig);
  const travelConfigured = travelResult.configured;
  const travelPercentage = travelResult.configured ? travelResult.percentage : null;
  const travelCharge = travelResult.configured ? cleaningSubtotal * travelResult.percentage : 0;
  if (!travelResult.configured) {
    manualReviewReasons.push(travelResult.reason);
  }

  // Supplies/equipment is banded by square footage, not size tier — use the
  // customer's actual square footage when given, otherwise fall back to the
  // size tier's own included allowance (never an invented number). Airbnb
  // has its own sq-ft-only schedule, independent of the selected cleaning
  // type — see AIRBNB_SUPPLIES_CONFIG.
  const suppliesEquipmentConfig = overrides.suppliesEquipmentConfig ?? SUPPLIES_EQUIPMENT_CONFIG;
  const airbnbSuppliesConfig = overrides.airbnbSuppliesConfig ?? AIRBNB_SUPPLIES_CONFIG;
  const effectiveSquareFeet = input.squareFeet ?? resolveDefaultSquareFeet(input.sizeTier, squareFootageConfig);
  const suppliesResult: ReturnType<typeof getSuppliesEquipmentCharge> =
    effectiveSquareFeet === null
      ? { configured: false, reason: "SUPPLIES_EQUIPMENT_NOT_CONFIGURED" }
      : input.propertyKind === "airbnb"
        ? getAirbnbSuppliesCharge(effectiveSquareFeet, airbnbSuppliesConfig)
        : getSuppliesEquipmentCharge(input.cleaningType, effectiveSquareFeet, suppliesEquipmentConfig);
  const suppliesEquipmentConfigured = suppliesResult.configured;
  const suppliesEquipmentCharge = suppliesResult.configured ? suppliesResult.amount : 0;
  if (!suppliesResult.configured) {
    manualReviewReasons.push(suppliesResult.reason);
  }

  // Add-ons belong to INDIVIDUAL VISITS, owner-approved 2026-08-13. A
  // prepaid package has no single "once per quote" add-on charge — each of
  // its visits may carry its own selection, and the same add-on chosen on
  // two different visits must count twice, never inferred, never
  // multiplied across every visit automatically. `addOnIds` (a single flat
  // list) only has a valid meaning for a one-off request; for a package,
  // per-visit assignment comes from `visitAddOns` instead — see
  // packageAddOnsTotal/packageManualQuoteAddOns below.
  const isPackage = discountProgram === "prepaid_package";

  const resolvedMovePackageLevel: MovePackageLevel | null =
    input.cleaningType === "move" ? (input.movePackageLevel ?? "basic") : null;
  const isMoveComplete = resolvedMovePackageLevel === "complete";

  let pricedAddOns: CalculationResult["pricedAddOns"] = [];
  let pricedAddOnsTotal = 0;
  let manualQuoteAddOns: CalculationResult["manualQuoteAddOns"] = [];
  let packageAddOnsTotal = 0;
  const packageManualQuoteAddOns: CalculationResult["packageManualQuoteAddOns"] = [];
  const packagePricedAddOns: CalculationResult["packagePricedAddOns"] = [];
  const includedByCompletePackage: ManualQuoteAddOnResult[] = [];

  if (isPackage) {
    const visitAddOns = input.visitAddOns;
    if (visitAddOns && visitAddOns.length > 0) {
      visitAddOns.forEach((addOnIdsForVisit, index) => {
        const visitNumber = index + 1;
        // A Complete package folds Refrigerator/Oven/Cabinet Interior in
        // automatically — strip them from every visit's own selection so
        // they're never independently chargeable, even under a manipulated
        // request. Enforced here server-side, not merely by UI checkboxes.
        let idsForVisit = addOnIdsForVisit;
        if (isMoveComplete) {
          const split = splitCompletePackageAddOns(addOnIdsForVisit);
          idsForVisit = split.remaining;
          for (const included of split.included) {
            includedByCompletePackage.push({ ...included, visitNumber });
          }
        }
        const classified = classifyAddOns(idsForVisit);
        packageAddOnsTotal += classified.pricedTotal;
        // Keep each visit's own priced add-ons — including pricingKind —
        // rather than collapsing to a bare number. Losing "starting_at"
        // here would let a non-guaranteed estimate masquerade as an exact
        // payable total once summed into packageAddOnsTotal/prepaidPackageTotal.
        for (const priced of classified.priced) {
          packagePricedAddOns.push({ ...priced, visitNumber });
        }
        for (const manual of classified.manual) {
          packageManualQuoteAddOns.push({ ...manual, visitNumber });
        }
      });
      if (packageManualQuoteAddOns.length > 0) {
        manualReviewReasons.push("MANUAL_QUOTE_ADD_ON_SELECTED");
      }
    } else if (input.addOnIds.length > 0) {
      // Add-ons were submitted but there's no visit assignment to attribute
      // them to — the engine never infers which visit(s) receive them.
      manualReviewReasons.push("ADD_ON_VISIT_ASSIGNMENT_REQUIRED");
    }
  } else {
    let idsForPricing = input.addOnIds;
    if (isMoveComplete) {
      const split = splitCompletePackageAddOns(input.addOnIds);
      idsForPricing = split.remaining;
      includedByCompletePackage.push(...split.included);
    }
    const classified = classifyAddOns(idsForPricing);
    pricedAddOns = classified.priced;
    pricedAddOnsTotal = classified.pricedTotal;
    manualQuoteAddOns = classified.manual;
    if (manualQuoteAddOns.length > 0) {
      manualReviewReasons.push("MANUAL_QUOTE_ADD_ON_SELECTED");
    }
  }

  // Quantified (per-unit) add-ons from the quote — sofa seats and windows —
  // are included on every prepaid-package visit at the same per-visit amount
  // (never package-discounted). They enter preDiscountTotal / calculatedTotal
  // so prepaidPackageTotal = rawCalculatedTotal × visitCount includes them.
  // Classic flat addOnIds stay package-mode-only via visitAddOns above; outdoor
  // selections still have no package assignment path and stay one-off-only.
  const quantifiedClassification = classifyQuantifiedAddOns(input.quantifiedAddOns);
  const quantifiedAddOns = quantifiedClassification.priced;
  const quantifiedAddOnsTotal = quantifiedClassification.pricedTotal;

  const outdoorClassification = isPackage
    ? { priced: [], pricedTotal: 0, manual: [], reasons: [] }
    : classifyOutdoorSelection(input.outdoorSelection);
  const outdoorCharges = outdoorClassification.priced;
  const outdoorChargesTotal = outdoorClassification.pricedTotal;
  const outdoorManualCharges = outdoorClassification.manual;
  for (const reason of outdoorClassification.reasons) {
    manualReviewReasons.push(reason);
  }

  // True whenever any add-on contributing to the returned total(s) is
  // "starting_at" rather than "fixed" — a caller (future UI/payment code)
  // must check this before treating calculatedTotal/preDiscountTotal (or,
  // for a package, prepaidPackageTotal/effectivePricePerVisit) as an
  // authoritative guaranteed payable amount. A starting-at minimum is a
  // floor, not a promise.
  const hasStartingAtPricing = isPackage
    ? packagePricedAddOns.some((addOn) => addOn.pricingKind === "starting_at")
    : pricedAddOns.some((addOn) => addOn.pricingKind === "starting_at");

  const preDiscountTotal =
    cleaningSubtotal + travelCharge + suppliesEquipmentCharge + pricedAddOnsTotal + outdoorChargesTotal + quantifiedAddOnsTotal;

  // $99 minimum enforcement — a hard backend rule, not display logic. The
  // discount actually applied is capped so the final total never drops
  // below MINIMUM_SERVICE_TOTAL.
  const requestedDiscountTotal = firstCleaningDiscount + recurringAdjustment + packageDiscount;
  const maximumAllowedDiscount = Math.max(0, preDiscountTotal - MINIMUM_SERVICE_TOTAL);
  const actualDiscountTotal = Math.max(0, Math.min(requestedDiscountTotal, maximumAllowedDiscount));
  const minimumServiceTotalApplied = actualDiscountTotal < requestedDiscountTotal;

  if (minimumServiceTotalApplied && requestedDiscountTotal > 0) {
    // Scale every contributing component down by the same ratio so the
    // returned breakdown stays internally consistent with calculatedTotal
    // (relevant only for the two-part prepaid-package discount; the other
    // programs contribute a single component).
    const scale = actualDiscountTotal / requestedDiscountTotal;
    firstCleaningDiscount *= scale;
    recurringAdjustment *= scale;
    packageDiscount *= scale;
  }

  // Raw (unrounded) per-visit price — kept at full precision because it
  // feeds the package-total multiplication below; rounding it first would
  // compound cent-level error across visitCount. calculatedTotal (the
  // public field) is the rounded, authoritative version of this same
  // figure. In package mode pricedAddOnsTotal is always 0 (add-ons are
  // per-visit, tracked separately in packageAddOnsTotal), so this is purely
  // the cleaning+travel+supplies portion, identical every visit.
  let rawCalculatedTotal = Math.max(MINIMUM_SERVICE_TOTAL, preDiscountTotal - actualDiscountTotal);

  // Move-In/Move-Out hierarchy + Complete package upgrade (owner-approved
  // hotfix, 2026-08-30): Basic Move must never price below the equivalent
  // Deep Cleaning for the SAME property/rooms/special rooms/sqft/condition/
  // zip/frequency/eligibility (no add-ons — those aren't part of the
  // hierarchy comparison). The equivalent Deep total is computed by
  // re-running this exact same trusted engine rather than duplicating its
  // formula (same pattern as estimate-with-comparison.ts's regular-vs-
  // first-cleaning comparison) — every later pricing step (discounts, $99
  // minimum) has already been applied identically to both sides by the time
  // they're compared, so the hierarchy holds through the final pre-tax
  // result, not just the raw subtotal.
  let moveEquivalentDeepTotal: number | null = null;
  let moveFloorApplied: boolean | null = null;
  let moveCompleteUpgrade: number | null = null;
  let moveCompleteUpgradeConfigured: boolean | null = null;
  let completePackageRecommended = false;

  if (input.cleaningType === "move") {
    const equivalentDeepResult = calculateEstimate(
      {
        ...input,
        cleaningType: "deep",
        movePackageLevel: undefined,
        moveDirection: undefined,
        addOnIds: [],
        visitAddOns: undefined,
        quantifiedAddOns: undefined,
        outdoorSelection: undefined,
      },
      overrides
    );
    moveEquivalentDeepTotal = equivalentDeepResult.calculatedTotal;

    const flooredTotal = Math.max(rawCalculatedTotal, moveEquivalentDeepTotal);
    moveFloorApplied = flooredTotal > rawCalculatedTotal;
    rawCalculatedTotal = flooredTotal;

    const moveCompleteUpgradeConfig = overrides.moveCompleteUpgradeConfig ?? MOVE_COMPLETE_UPGRADE_CONFIG;
    const upgradeResult =
      effectiveSquareFeet === null
        ? ({ configured: false, reason: "MOVE_COMPLETE_UPGRADE_NOT_CONFIGURED" } as const)
        : getMoveCompleteUpgrade(effectiveSquareFeet, moveCompleteUpgradeConfig);

    if (resolvedMovePackageLevel === "complete") {
      if (upgradeResult.configured) {
        moveCompleteUpgrade = upgradeResult.amount;
        moveCompleteUpgradeConfigured = true;
        rawCalculatedTotal += moveCompleteUpgrade;
      } else {
        // Complete itself needs a custom quote — Basic must not be
        // destroyed by this. rawCalculatedTotal stays the valid Basic
        // total; the gap is surfaced via manualReviewReasons instead.
        moveCompleteUpgrade = 0;
        moveCompleteUpgradeConfigured = false;
        manualReviewReasons.push(upgradeResult.reason);
      }
    } else {
      moveCompleteUpgrade = 0;
      moveCompleteUpgradeConfigured = true;

      // Informational only — never auto-switches movePackageLevel or pricing.
      const standaloneInteriorTotal = pricedAddOns
        .filter((addOn) => COMPLETE_MOVE_PACKAGE_ADD_ONS.includes(addOn.id))
        .reduce((sum, addOn) => sum + addOn.amount, 0);
      if (upgradeResult.configured && standaloneInteriorTotal > upgradeResult.amount) {
        completePackageRecommended = true;
      }
    }
  }

  const calculatedTotal = roundToCents(rawCalculatedTotal);

  // Only the prepaid package has a fixed, known visit count the customer
  // commits to and pays for upfront, so only it gets a meaningful "total
  // for all visits" — ordinary open-ended recurring pricing does not.
  // Round once, at the very end, over the full-precision sum — never round
  // the per-visit or per-add-on components first.
  const prepaidPackageTotal = isPackage
    ? roundToCents(rawCalculatedTotal * input.visitCount + packageAddOnsTotal)
    : null;

  // Reporting convenience only — an average, not a literal per-visit price,
  // since individual visits can carry different add-ons.
  const effectivePricePerVisit =
    prepaidPackageTotal !== null ? roundToCents(prepaidPackageTotal / input.visitCount) : null;

  const recommendedService: CalculationResult["recommendedService"] =
    input.cleaningType === "standard" && input.condition === "heavy" ? "deep" : null;

  // A required configuration input is missing — this can never be presented
  // as a complete, final instant quote (owner message 2026-08-12, items 2-5).
  const hasBlockingConfigurationGap =
    !travelConfigured ||
    !suppliesEquipmentConfigured ||
    !squareFootageConfigured ||
    !roomAdjustmentConfigured ||
    manualReviewReasons.includes("BEDROOMS_ABOVE_AUTOMATIC_QUOTE_LIMIT") ||
    manualReviewReasons.includes("BATHROOMS_ABOVE_AUTOMATIC_QUOTE_LIMIT");

  const base = {
    pricingVersion: PRICING_VERSION,
    calculatedAt: input.asOf.toISOString(),
    propertyKind: input.propertyKind,
    cleaningType: input.cleaningType,
    condition: input.condition,
    sizeTier: input.sizeTier,
    basePrice,
    roomAdjustments,
    roomAdjustmentConfigured,
    specialRoomCharges,
    specialRoomChargesTotal,
    specialRoomsConfigured,
    squareFootageMultiplier,
    squareFootageConfigured,
    conditionMultiplier,
    cleaningSubtotal,
    frequency: input.frequency,
    visitCount: input.visitCount,
    discountProgram,
    recurringAdjustment,
    packageDiscount,
    travelPercentage,
    travelCharge,
    travelConfigured,
    suppliesEquipmentCharge,
    suppliesEquipmentConfigured,
    pricedAddOns,
    pricedAddOnsTotal,
    manualQuoteAddOns,
    packageAddOnsTotal,
    packagePricedAddOns,
    packageManualQuoteAddOns,
    quantifiedAddOns,
    quantifiedAddOnsTotal,
    movePackageLevel: resolvedMovePackageLevel,
    moveDirection: input.cleaningType === "move" ? (input.moveDirection ?? null) : null,
    moveEquivalentDeepTotal,
    moveFloorApplied,
    moveCompleteUpgrade,
    moveCompleteUpgradeConfigured,
    includedByCompletePackage,
    completePackageRecommended,
    outdoorCharges,
    outdoorChargesTotal,
    outdoorManualCharges,
    activeFirstCleaningOfferPercent,
    firstCleaningEligible: input.firstCleaningEligible,
    firstCleaningDiscount,
    preDiscountTotal,
    calculatedTotal,
    hasStartingAtPricing,
    prepaidPackageTotal,
    effectivePricePerVisit,
    minimumServiceTotalApplied,
    recommendedService,
  };

  const hasManualQuoteAddOn =
    manualQuoteAddOns.length > 0 ||
    packageManualQuoteAddOns.length > 0 ||
    manualReviewReasons.includes("ADD_ON_VISIT_ASSIGNMENT_REQUIRED") ||
    outdoorManualCharges.length > 0 ||
    moveCompleteUpgradeConfigured === false;

  if (hasBlockingConfigurationGap) {
    return {
      ...base,
      estimateType: "manual-review",
      range: null,
      manualReviewRequired: true,
      manualReviewReasons,
    };
  }

  const range = buildEstimateRange(calculatedTotal, input.condition, minimumServiceTotalApplied);

  return {
    ...base,
    estimateType: "instant-range",
    range,
    manualReviewRequired: hasManualQuoteAddOn,
    manualReviewReasons,
  };
}
