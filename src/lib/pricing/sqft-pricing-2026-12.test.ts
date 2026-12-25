import { describe, expect, it } from "vitest";
import { calculateEstimate } from "./calculate-estimate";
import {
  getSquareFootageSurcharge,
  includedSquareFeetForBedrooms,
} from "./square-footage";
import { resolveSizeTier } from "@/lib/instant-quote/size-tier";
import type { CalculationInput, CleaningType, Condition } from "./types";

const ASOF = new Date("2026-12-25T12:00:00-06:00");

function quote(o: {
  beds: number;
  full: number;
  half?: number;
  sqft?: number;
  service?: CleaningType;
  condition?: Condition;
  zip?: string;
  promo?: boolean;
}): CalculationInput {
  const input: CalculationInput = {
    propertyKind: "home",
    cleaningType: o.service ?? "standard",
    condition: o.condition ?? "moderate",
    sizeTier: resolveSizeTier(o.beds),
    rooms: { bedrooms: o.beds, fullBathrooms: o.full, halfBathrooms: o.half ?? 0 },
    zip: o.zip ?? "75034",
    frequency: "one_time",
    isPrepaidPackage: false,
    visitCount: 1,
    addOnIds: [],
    firstCleaningEligible: o.promo ?? false,
    asOf: ASOF,
  };
  if (o.sqft !== undefined) input.squareFeet = o.sqft;
  return input;
}

describe("fixed-dollar square-footage surcharge", () => {
  it("uses the finalized included allowances by bedroom count", () => {
    expect([0, 1, 2, 3, 4, 5].map(includedSquareFeetForBedrooms)).toEqual([500, 600, 1000, 1500, 2000, 2000]);
  });

  it("prorates smoothly instead of rounding up to 100-sq-ft chunks", () => {
    expect(getSquareFootageSurcharge("standard", 2, 1050)).toBeCloseTo(3);
    expect(getSquareFootageSurcharge("deep", 2, 1050)).toBeCloseTo(5);
    expect(getSquareFootageSurcharge("move", 4, 2900)).toBeCloseTo(90);
    expect(getSquareFootageSurcharge("standard", 4, 1900)).toBe(0);
  });

  it("adds the surcharge before the condition multiplier and leaves the old multiplier at 1.00", () => {
    const base = calculateEstimate(quote({ beds: 2, full: 2, sqft: 1000, condition: "heavy" }));
    const bigger = calculateEstimate(quote({ beds: 2, full: 2, sqft: 1500, condition: "heavy" }));
    expect(bigger.squareFootageMultiplier).toBe(1);
    // 500 extra sq ft × $6/100 = $30, × 1.15 Heavy
    expect(bigger.cleaningSubtotal - base.cleaningSubtotal).toBeCloseTo(34.5);
  });
});

describe("monotonic bedroom floor", () => {
  it("never lets a larger bedroom count quote cheaper at the same bathrooms and square footage", () => {
    let inversions = 0;
    for (const service of ["standard", "deep", "move"] as CleaningType[]) {
      for (const [full, half] of [[1, 0], [2, 0], [3, 1], [4, 0]] as [number, number][]) {
        for (let sqft = 600; sqft <= 4500; sqft += 100) {
          for (let b = 0; b < 5; b++) {
            const small = calculateEstimate(quote({ beds: b, full, half, sqft, service }));
            const big = calculateEstimate(quote({ beds: b + 1, full, half, sqft, service }));
            if (small.estimateType !== "instant-range" || big.estimateType !== "instant-range") continue;
            if (big.calculatedTotal < small.calculatedTotal - 0.005) inversions++;
            if (big.range!.lower < small.range!.lower || big.range!.upper < small.range!.upper) inversions++;
          }
        }
      }
    }
    expect(inversions).toBe(0);
  });

  it("raises a 4-bed quote to a smaller bedroom count's price when that price is higher", () => {
    const input = quote({ beds: 4, full: 3, half: 1, sqft: 2900, service: "deep", zip: "76227", promo: true });
    const floored = calculateEstimate(input);
    const raw = calculateEstimate(input, { skipBedroomMonotonicFloor: true });
    expect(raw.calculatedTotal).toBeCloseTo(395.22);
    expect(floored.calculatedTotal).toBeGreaterThan(raw.calculatedTotal);
    expect(floored.sizeTier).toBe("4br_plus");
  });
});

describe("automatic-quote limits", () => {
  it("routes homes over 4,500 sq ft to manual review", () => {
    const r = calculateEstimate(quote({ beds: 4, full: 3, sqft: 4501, service: "deep" }));
    expect(r.estimateType).toBe("manual-review");
    expect(r.manualReviewReasons).toContain("SQUARE_FOOTAGE_BEYOND_CONFIGURED_LIMIT");
    expect(calculateEstimate(quote({ beds: 4, full: 3, sqft: 4500, service: "deep" })).estimateType).toBe("instant-range");
  });

  it("routes more than 5 bedrooms to manual review", () => {
    const r = calculateEstimate(quote({ beds: 6, full: 3, sqft: 2500, service: "deep" }));
    expect(r.estimateType).toBe("manual-review");
    expect(r.manualReviewReasons).toContain("BEDROOMS_ABOVE_AUTOMATIC_QUOTE_LIMIT");
  });

  it("routes more than 4.5 bathrooms to manual review, while 4.5 stays automatic", () => {
    const r = calculateEstimate(quote({ beds: 4, full: 5, sqft: 2500, service: "deep" }));
    expect(r.estimateType).toBe("manual-review");
    expect(r.manualReviewReasons).toContain("BATHROOMS_ABOVE_AUTOMATIC_QUOTE_LIMIT");
    expect(calculateEstimate(quote({ beds: 4, full: 4, half: 1, sqft: 2500, service: "deep" })).estimateType).toBe("instant-range");
  });
});

describe("historical Light condition", () => {
  it("still prices a saved Light quote exactly like Moderate (1.00x), so historical records stay readable", () => {
    const light = calculateEstimate(quote({ beds: 3, full: 2, sqft: 1800, condition: "light", service: "deep" }));
    const moderate = calculateEstimate(quote({ beds: 3, full: 2, sqft: 1800, condition: "moderate", service: "deep" }));
    expect(light.estimateType).toBe("instant-range");
    expect(light.calculatedTotal).toBeCloseTo(moderate.calculatedTotal);
    expect(light.conditionMultiplier).toBe(1);
  });
});
