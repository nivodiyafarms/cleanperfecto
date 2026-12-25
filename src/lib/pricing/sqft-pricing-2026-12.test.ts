import { describe, expect, it } from "vitest";
import { calculateEstimate } from "./calculate-estimate";
import {
  getSquareFootageSurcharge,
  includedSquareFeetForBedrooms,
} from "./square-footage";
import { getRoomAdjustment, ROOM_ADJUSTMENT_CONFIG } from "./room-adjustments";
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

describe("bedroom floor removed", () => {
  it("prices a 4-bed home on its own inputs, with no bedroom floor raising it", () => {
    const input = quote({ beds: 4, full: 3, half: 1, sqft: 2900, service: "deep", zip: "76227", promo: true });
    const r = calculateEstimate(input);
    expect(r.estimateType).toBe("instant-range");
    expect(r.roomAdjustments).toBeCloseTo(15);
    expect(r.calculatedTotal).toBeCloseTo(395.22);
  });
});

describe("unrealistic-configuration manual-review guardrails", () => {
  it("routes square footage above the bedroom count's auto-quote cap to manual review", () => {
    const caps: [number, number][] = [[0, 1000], [1, 1500], [2, 2500], [3, 3500], [4, 4500], [5, 4500]];
    for (const [beds, cap] of caps) {
      const atCap = calculateEstimate(quote({ beds, full: 1, sqft: cap, service: "deep" }));
      expect(atCap.estimateType, beds + "bd at " + cap).toBe("instant-range");
      const over = calculateEstimate(quote({ beds, full: 1, sqft: cap + 25, service: "deep" }));
      expect(over.estimateType, beds + "bd at " + (cap + 25)).toBe("manual-review");
      expect(over.manualReviewReasons).toContain("SQUARE_FOOTAGE_BEYOND_CONFIGURED_LIMIT");
    }
  });

  it("routes bathrooms above max(1.5, bedrooms + 1) to manual review, keeping up to bedrooms + 1 automatic", () => {
    // Studio: max 1.5 baths.
    expect(calculateEstimate(quote({ beds: 0, full: 1, half: 1, sqft: 700 })).estimateType).toBe("instant-range");
    expect(calculateEstimate(quote({ beds: 0, full: 2, sqft: 700 })).estimateType).toBe("manual-review");
    // 1 bed: max 2 baths.
    expect(calculateEstimate(quote({ beds: 1, full: 2, sqft: 900 })).estimateType).toBe("instant-range");
    expect(calculateEstimate(quote({ beds: 1, full: 2, half: 1, sqft: 900 })).estimateType).toBe("manual-review");
    // 2 bed: max 3 baths.
    expect(calculateEstimate(quote({ beds: 2, full: 3, sqft: 1200 })).estimateType).toBe("instant-range");
    const twoBed = calculateEstimate(quote({ beds: 2, full: 3, half: 1, sqft: 1500 }));
    expect(twoBed.estimateType).toBe("manual-review");
    expect(twoBed.manualReviewReasons).toContain("BATHROOMS_ABOVE_AUTOMATIC_QUOTE_LIMIT");
    // 3 bed: max 4 baths.
    expect(calculateEstimate(quote({ beds: 3, full: 4, sqft: 1800 })).estimateType).toBe("instant-range");
    expect(calculateEstimate(quote({ beds: 3, full: 4, half: 1, sqft: 1800 })).estimateType).toBe("manual-review");
    // 4 and 5 bed: overall 4.5-bath limit still applies.
    expect(calculateEstimate(quote({ beds: 4, full: 4, half: 1, sqft: 2500 })).estimateType).toBe("instant-range");
    expect(calculateEstimate(quote({ beds: 5, full: 5, sqft: 2500 })).estimateType).toBe("manual-review");
  });
});

describe("combined half-bath math", () => {
  it("counts a half bath toward unused included full baths, so 1.5 baths never costs more than 2 full baths", () => {
    // 3br baseline includes 2 full baths: 1 full + 1 half = 1.5 total, below the included 2.
    expect(getRoomAdjustment("standard", "3br_2ba", { bedrooms: 3, fullBathrooms: 1, halfBathrooms: 1 })).toEqual({
      configured: true,
      amount: 0,
    });
    // 4br_plus baseline includes 3 full baths: 2 full + 1 half = 2.5 total.
    expect(getRoomAdjustment("deep", "4br_plus", { bedrooms: 4, fullBathrooms: 2, halfBathrooms: 1 })).toEqual({
      configured: true,
      amount: 0,
    });
  });

  it("still charges half the full-bath rate for each extra half bath above the included baseline", () => {
    expect(getRoomAdjustment("standard", "3br_2ba", { bedrooms: 3, fullBathrooms: 2, halfBathrooms: 1 })).toEqual({
      configured: true,
      amount: 12.5,
    });
    expect(getRoomAdjustment("deep", "3br_2ba", { bedrooms: 3, fullBathrooms: 3, halfBathrooms: 1 })).toEqual({
      configured: true,
      amount: 45,
    });
  });

  it("production half-bath rates are exactly half the full-bath rates", () => {
    for (const t of ["standard", "deep", "move"] as CleaningType[]) {
      expect(ROOM_ADJUSTMENT_CONFIG[t].additionalHalfBathroomCharge).toBe(
        (ROOM_ADJUSTMENT_CONFIG[t].additionalFullBathroomCharge ?? 0) / 2
      );
    }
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
