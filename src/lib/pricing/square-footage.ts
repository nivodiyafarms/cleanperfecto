import { SIZE_TIER_BASELINE_ROOMS } from "./config";
import type { CleaningType, RoomCounts, SizeTier } from "./types";

export interface SquareFootageBand {
  sizeTier: SizeTier;
  /** Square footage included in the base price at multiplier 1.00. */
  includedSqFt: number;
  /** Size of each additional band beyond includedSqFt. */
  additionalBandSqFt: number;
  /** Multiplier added per additional band beyond includedSqFt. */
  multiplierPerBand: number;
  /** Sizes beyond this require manual review rather than an invented multiplier. */
  maxConfiguredSqFt: number;
}

export type SquareFootageLookupResult =
  | { configured: true; multiplier: number }
  | {
      configured: false;
      reason: "SQUARE_FOOTAGE_NOT_CONFIGURED" | "SQUARE_FOOTAGE_BEYOND_CONFIGURED_LIMIT";
    };

/**
 * Production square-footage table, owner-approved 2026-08-13. Square
 * footage is a secondary correction on top of the bedroom/bathroom-driven
 * base price — each tier gets a generous included allowance, then +5% per
 * additional 500 sq ft (partial bands round up to a full band), capped at
 * 3 bands (+15%, 1,500 sq ft above allowance) before requiring manual
 * review. Shared by Standard, Deep, and Move-In/Move-Out (all keyed by
 * SizeTier only — no separate table exists per cleaning type). A customer
 * who never provides square footage skips this lookup entirely (multiplier
 * stays 1.00, no manual review) — this table only matters once square
 * footage IS supplied. Tests must inject their own fixtures via the
 * `config` parameter, never this array.
 */
export const SQUARE_FOOTAGE_CONFIG: SquareFootageBand[] = [
  { sizeTier: "studio_1ba", includedSqFt: 750, additionalBandSqFt: 500, multiplierPerBand: 0.05, maxConfiguredSqFt: 2250 },
  { sizeTier: "1br_1ba", includedSqFt: 1000, additionalBandSqFt: 500, multiplierPerBand: 0.05, maxConfiguredSqFt: 2500 },
  { sizeTier: "2br_2ba", includedSqFt: 1600, additionalBandSqFt: 500, multiplierPerBand: 0.05, maxConfiguredSqFt: 3100 },
  { sizeTier: "3br_2ba", includedSqFt: 2200, additionalBandSqFt: 500, multiplierPerBand: 0.05, maxConfiguredSqFt: 3700 },
  { sizeTier: "4br_plus", includedSqFt: 3000, additionalBandSqFt: 500, multiplierPerBand: 0.05, maxConfiguredSqFt: 4500 },
];

/**
 * Resolves the square footage used as size *context* for modules that need
 * a concrete number even when the customer didn't supply one (currently:
 * supplies-equipment.ts). Falls back to the size tier's own included
 * allowance above — never an invented number. Returns null only if the
 * given config has no entry for the size tier at all (e.g. an isolated
 * test fixture), in which case the caller should treat size as unresolved.
 */
export function resolveDefaultSquareFeet(
  sizeTier: SizeTier,
  config: SquareFootageBand[] = SQUARE_FOOTAGE_CONFIG
): number | null {
  const band = config.find((entry) => entry.sizeTier === sizeTier);
  return band ? band.includedSqFt : null;
}

export function getSquareFootageMultiplier(
  sizeTier: SizeTier,
  squareFeet: number,
  config: SquareFootageBand[] = SQUARE_FOOTAGE_CONFIG
): SquareFootageLookupResult {
  const band = config.find((entry) => entry.sizeTier === sizeTier);
  if (!band) {
    return { configured: false, reason: "SQUARE_FOOTAGE_NOT_CONFIGURED" };
  }
  if (squareFeet > band.maxConfiguredSqFt) {
    return { configured: false, reason: "SQUARE_FOOTAGE_BEYOND_CONFIGURED_LIMIT" };
  }
  if (squareFeet <= band.includedSqFt) {
    return { configured: true, multiplier: 1 };
  }
  const extraSqFt = squareFeet - band.includedSqFt;
  const bandsUsed = Math.ceil(extraSqFt / band.additionalBandSqFt);
  return { configured: true, multiplier: 1 + bandsUsed * band.multiplierPerBand };
}


// ---------------------------------------------------------------------------
// Fixed-dollar square-footage surcharge (finalized 2026-12-25). Replaces the
// old percentage multiplier above for NEW calculations: each bedroom count
// has an included square footage, and every square foot above it adds a
// prorated fixed dollar amount (never rounded up to 100-sq-ft chunks).
// SQUARE_FOOTAGE_CONFIG above is kept only for resolveDefaultSquareFeet
// (supplies/equipment fallback when square footage is not supplied) and for
// historical reference.
// ---------------------------------------------------------------------------

/** Square footage included in the base price, by bedroom count (0 = Studio). */
export const INCLUDED_SQFT_BY_BEDROOMS: Record<number, number> = {
  0: 500,
  1: 600,
  2: 1000,
  3: 1500,
  4: 2000,
  5: 2000,
};

/** Dollars added per 100 sq ft above the included allowance. */
export const SQFT_SURCHARGE_PER_100: Record<CleaningType, number> = {
  standard: 6,
  deep: 10,
  move: 10,
};

/** Largest surcharge still auto-quoted; anything above routes to manual review (never silently capped). */
export const MAX_SQFT_SURCHARGE: Record<CleaningType, number> = {
  standard: 240,
  deep: 400,
  move: 400,
};

export const AUTO_QUOTE_MAX_SQFT = 4500;

/**
 * Largest square footage still auto-quoted, by bedroom count (0 = Studio).
 * Simplified guardrail (finalized 2026-12-25): unrealistic bedroom/size
 * combinations (e.g. a 1-bedroom home of 2,900 sq ft) go to manual review
 * instead of being auto-priced.
 */
export const MAX_AUTO_QUOTE_SQFT_BY_BEDROOMS: Record<number, number> = {
  0: 1000,
  1: 1500,
  2: 2500,
  3: 3500,
  4: 4500,
  5: 4500,
};

/**
 * Largest bathroom count still auto-quoted for a bedroom count: more
 * bathrooms than max(1.5, bedrooms + 1) is an unrealistic combination
 * and goes to manual review.
 */
export function maxAutoQuoteBathroomsForBedrooms(bedrooms: number): number {
  return Math.max(1.5, bedrooms + 1);
}

export const AUTO_QUOTE_MAX_BEDROOMS = 5;
export const AUTO_QUOTE_MAX_BATHROOMS = 4.5;

export function includedSquareFeetForBedrooms(bedrooms: number): number {
  const key = Math.max(0, Math.min(5, Math.floor(bedrooms)));
  return INCLUDED_SQFT_BY_BEDROOMS[key];
}

/** Prorated fixed-dollar surcharge above the included allowance (unrounded). */
export function getSquareFootageSurcharge(
  cleaningType: CleaningType,
  bedrooms: number,
  squareFeet: number
): number {
  const extra = Math.max(0, squareFeet - includedSquareFeetForBedrooms(bedrooms));
  return (extra / 100) * SQFT_SURCHARGE_PER_100[cleaningType];
}

export function sizeTierForBedrooms(bedrooms: number): SizeTier {
  if (bedrooms <= 0) return "studio_1ba";
  if (bedrooms === 1) return "1br_1ba";
  if (bedrooms === 2) return "2br_2ba";
  if (bedrooms === 3) return "3br_2ba";
  return "4br_plus";
}

/** Bedroom count for an input — actual rooms when supplied, else the size tier's baseline. */
export function resolveBedroomCount(sizeTier: SizeTier, rooms: RoomCounts | undefined): number {
  return rooms ? rooms.bedrooms : SIZE_TIER_BASELINE_ROOMS[sizeTier].bedrooms;
}

/** Total bathrooms, counting each half bath as 0.5. */
export function resolveBathroomCount(sizeTier: SizeTier, rooms: RoomCounts | undefined): number {
  const full = rooms ? rooms.fullBathrooms : SIZE_TIER_BASELINE_ROOMS[sizeTier].fullBathrooms;
  const half = rooms ? rooms.halfBathrooms : SIZE_TIER_BASELINE_ROOMS[sizeTier].halfBathrooms;
  return full + half * 0.5;
}
