import { describe, expect, it } from "vitest";
import {
  mergeQuantifiedAddOnsFromFormSubmission,
  parseQuantifiedAddOnsFromFormData,
  priceVisitQuantifiedAddOns,
  quantifiedResultsFromPricingSnapshot,
  resolveDisplayedQuantifiedQuantity,
} from "./visit-quantified-add-ons";

describe("priceVisitQuantifiedAddOns", () => {
  const included = [
    { id: "sofa_cleaning" as const, label: "Sofa / Couch Cleaning", quantity: 3, amount: 57 },
  ];

  it("charges only the difference when this-visit total exceeds package inclusion", () => {
    const priced = priceVisitQuantifiedAddOns([{ id: "sofa_cleaning", quantity: 5 }], included);
    expect(priced.pricedTotal).toBe(95);
    expect(priced.includedTotal).toBe(57);
    expect(priced.extraAmount).toBe(38);
  });

  it("does not re-charge unchanged included quantities (preserves saved amount)", () => {
    const priced = priceVisitQuantifiedAddOns([{ id: "sofa_cleaning", quantity: 3 }], included);
    expect(priced.priced[0]?.amount).toBe(57);
    expect(priced.extraAmount).toBe(0);
  });

  it("charges full catalog amount when nothing was included", () => {
    const priced = priceVisitQuantifiedAddOns([{ id: "sofa_cleaning", quantity: 3 }], []);
    expect(priced.extraAmount).toBe(57);
  });

  it("does not auto-credit when this-visit quantity is below inclusion", () => {
    const priced = priceVisitQuantifiedAddOns([{ id: "sofa_cleaning", quantity: 1 }], included);
    expect(priced.extraAmount).toBe(0);
  });
});

describe("quantifiedResultsFromPricingSnapshot", () => {
  it("reads CalculationResult-shaped booking snapshots", () => {
    const lines = quantifiedResultsFromPricingSnapshot({
      input: {},
      result: {
        quantifiedAddOns: [
          { id: "interior_window_detailing", label: "Interior Window Detailing", quantity: 5, amount: 50 },
        ],
      },
    });
    expect(lines).toEqual([
      { id: "interior_window_detailing", label: "Interior Window Detailing", quantity: 5, amount: 50 },
    ]);
  });
});

describe("parseQuantifiedAddOnsFromFormData", () => {
  it("accepts positive integer quantities and records explicit zeros", () => {
    const form = new FormData();
    form.set("quantified_sofa_cleaning", "3");
    form.set("quantified_interior_window_detailing", "0");
    const parsed = parseQuantifiedAddOnsFromFormData(form);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value).toEqual([{ id: "sofa_cleaning", quantity: 3 }]);
      expect(parsed.explicitIds.sort()).toEqual(["interior_window_detailing", "sofa_cleaning"]);
    }
  });

  it("rejects duplicate-invalid fractions", () => {
    const form = new FormData();
    form.set("quantified_sofa_cleaning", "2.5");
    const parsed = parseQuantifiedAddOnsFromFormData(form);
    expect(parsed.ok).toBe(false);
  });
});

describe("mergeQuantifiedAddOnsFromFormSubmission (Fix 1)", () => {
  const prior = [
    { id: "sofa_cleaning" as const, quantity: 5 },
    { id: "interior_window_detailing" as const, quantity: 2 },
  ];

  it("treats explicit 0 as none for this visit (clears prior seats)", () => {
    const merged = mergeQuantifiedAddOnsFromFormSubmission(prior, {
      value: [],
      explicitIds: ["sofa_cleaning", "interior_window_detailing"],
    });
    expect(merged).toEqual([]);
  });

  it("preserves omitted fields while applying submitted ones", () => {
    const merged = mergeQuantifiedAddOnsFromFormSubmission(prior, {
      value: [{ id: "sofa_cleaning", quantity: 7 }],
      explicitIds: ["sofa_cleaning"],
    });
    expect(merged).toEqual([
      { id: "sofa_cleaning", quantity: 7 },
      { id: "interior_window_detailing", quantity: 2 },
    ]);
  });

  it("returns undefined when no quantified fields were submitted (keep prior)", () => {
    expect(mergeQuantifiedAddOnsFromFormSubmission(prior, { value: [], explicitIds: [] })).toBeUndefined();
  });

  it("prefills display quantity from visit snapshot over inclusion", () => {
    expect(
      resolveDisplayedQuantifiedQuantity(
        "sofa_cleaning",
        { quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 5 }] },
        { result: { quantifiedAddOns: [{ id: "sofa_cleaning", label: "Sofa / Couch Cleaning", quantity: 3, amount: 57 }] } }
      )
    ).toBe(5);
  });
});
