import { describe, expect, it } from "vitest";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import type { CalculationInput } from "@/lib/pricing/types";
import {
  extrasLinesFromSnapshot,
  formatCustomerIncludedLine,
  formatCustomerIncludedLines,
  formatExtraLine,
  formatExtraLines,
  hidesCustomerAmount,
  isCustomerIncludedInPriceExtra,
  partitionCustomerExtraLines,
} from "./extras-lines";
import {
  extrasSelectionFromSnapshotInput,
  hasAnyExtras,
  hasExplicitCustomizationParams,
  reconcileExtrasForCleaningType,
} from "@/components/quote-wizard/extras-selection";

const ASOF = new Date("2026-12-15T18:00:00Z");

function base(overrides: Partial<CalculationInput> = {}): CalculationInput {
  return {
    propertyKind: "home",
    cleaningType: "standard",
    condition: "light",
    sizeTier: "3br_2ba",
    rooms: { bedrooms: 3, fullBathrooms: 2, halfBathrooms: 0 },
    zip: "75035",
    frequency: "one_time",
    isPrepaidPackage: false,
    visitCount: 1,
    addOnIds: [],
    firstCleaningEligible: false,
    asOf: ASOF,
    ...overrides,
  };
}

function snap(input: CalculationInput) {
  return { input, result: calculateEstimate(input) };
}

describe("extrasLinesFromSnapshot", () => {
  it("no extras → None", () => {
    expect(formatExtraLines(extrasLinesFromSnapshot(snap(base())))).toEqual(["None"]);
  });

  it("single classic add-on with its saved price", () => {
    const lines = formatExtraLines(extrasLinesFromSnapshot(snap(base({ addOnIds: ["inside_oven"] }))));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/Oven/);
    expect(lines[0]).toMatch(/\$\d+\.\d\d/);
  });

  it("multiple extras across every category are all itemized", () => {
    const input = base({
      addOnIds: ["inside_oven", "inside_cabinets_drawers"],
      specialRooms: ["game_room", "media_room"],
      quantifiedAddOns: [
        { id: "sofa_cleaning", quantity: 3 },
        { id: "interior_window_detailing", quantity: 5 },
      ],
      outdoorSelection: { patioSqFt: 300, algaeMildewTreatmentSize: "small" },
    });
    const snapshot = snap(input);
    const lines = formatExtraLines(extrasLinesFromSnapshot(snapshot));
    const joined = lines.join("\n");
    expect(joined).toMatch(/Oven/);
    expect(joined).toMatch(/Cabinet/);
    expect(joined).toMatch(/Game Room/);
    expect(joined).toMatch(/Media/);
    expect(joined).toMatch(/3 seats/);
    expect(joined).toMatch(/5 panes/);
    expect(joined).toMatch(/Patio/);
    expect(joined).toMatch(/Algae|Mildew/);
    // Prices shown are the engine's own saved amounts.
    const sofa = snapshot.result.quantifiedAddOns.find((q) => q.id === "sofa_cleaning")!;
    expect(joined).toContain(`$${sofa.amount.toFixed(2)}`);
  });

  it("quantity-based windows and sofa show quantities", () => {
    const lines = formatExtraLines(
      extrasLinesFromSnapshot(snap(base({ quantifiedAddOns: [{ id: "exterior_window_cleaning", quantity: 1 }, { id: "sofa_cleaning", quantity: 1 }] })))
    );
    expect(lines.join("\n")).toMatch(/1 pane\b/);
    expect(lines.join("\n")).toMatch(/1 seat\b/);
  });

  it("outdoor trio bundle is itemized", () => {
    const lines = formatExtraLines(extrasLinesFromSnapshot(snap(base({ outdoorSelection: { trio: "medium" } }))));
    expect(lines.join("\n")).toMatch(/Trio/);
  });

  it("custom-quote outdoor items are listed as custom quote", () => {
    const lines = formatExtraLines(extrasLinesFromSnapshot(snap(base({ outdoorSelection: { patioSqFt: 501 } }))));
    expect(lines.join("\n")).toMatch(/custom quote/);
  });

  it("admin formatExtraLine keeps Complete package dollar amount; customer hides it", () => {
    const moveExtras = extrasLinesFromSnapshot(
      snap(base({ cleaningType: "move", squareFeet: 1800, movePackageLevel: "complete" }))
    );
    const moveLine = moveExtras.find((line) => line.kind === "move_package")!;

    // Admin / internal: Complete package still shows $65 (or whatever the upgrade is)
    expect(formatExtraLine(moveLine)).toMatch(/Complete Move/);
    expect(formatExtraLine(moveLine)).toMatch(/\$\d+\.\d\d/);
    expect(formatExtraLines([moveLine])[0]).toMatch(/\$\d+\.\d\d/);

    // Customer: Complete package label only
    expect(hidesCustomerAmount(moveLine)).toBe(true);
    expect(formatCustomerIncludedLine(moveLine)).toBe("Complete Move-In/Move-Out package");
    expect(formatCustomerIncludedLine(moveLine)).not.toMatch(/\$/);

    const ovenExtras = extrasLinesFromSnapshot(snap(base({ addOnIds: ["inside_oven"] })));
    const ovenLine = ovenExtras.find((line) => line.kind === "add_on" && /Oven/i.test(line.label))!;
    expect(isCustomerIncludedInPriceExtra(ovenLine)).toBe(true);
    expect(formatCustomerIncludedLine(ovenLine)).toMatch(/Oven/);
    expect(formatCustomerIncludedLine(ovenLine)).toMatch(/\$\d+\.\d\d/);

    const { includedInPrice, separateQuote } = partitionCustomerExtraLines(moveExtras);
    expect(includedInPrice.some((line) => line.kind === "move_package")).toBe(true);
    expect(separateQuote).toHaveLength(0);
    expect(formatCustomerIncludedLines(includedInPrice).join("\n")).toContain("Complete Move-In/Move-Out package");
  });

  it("customer partition keeps custom-quote items separate from included-in-price extras", () => {
    const extras = extrasLinesFromSnapshot(
      snap(
        base({
          cleaningType: "standard",
          addOnIds: ["inside_oven", "carpet_shampooing"],
        })
      )
    );
    const { includedInPrice, separateQuote } = partitionCustomerExtraLines(extras);
    expect(includedInPrice.some((line) => /Oven/i.test(line.label) && line.amount !== null)).toBe(true);
    expect(separateQuote.some((line) => line.customQuote)).toBe(true);
    expect(separateQuote.every((line) => line.customQuote)).toBe(true);
  });

  it("historical quotes without extras or without a snapshot stay readable", () => {
    expect(formatExtraLines(extrasLinesFromSnapshot(null))).toEqual(["None"]);
    expect(formatExtraLines(extrasLinesFromSnapshot({}))).toEqual(["None"]);
    expect(formatExtraLines(extrasLinesFromSnapshot({ input: { addOnIds: [] }, result: { calculatedTotal: 150 } }))).toEqual(["None"]);
    // Old snapshot that kept ids on the input but no priced breakdown.
    expect(formatExtraLines(extrasLinesFromSnapshot({ input: { addOnIds: ["inside_oven"] }, result: {} }))[0]).toMatch(/Oven/);
  });
});

describe("extras selection helpers", () => {
  it("switching away from Move drops the Move package choice and keeps everything else", () => {
    const selection = {
      addOnIds: ["inside_oven" as const],
      specialRooms: ["game_room" as const],
      movePackageLevel: "complete" as const,
      quantifiedAddOns: [{ id: "sofa_cleaning" as const, quantity: 2 }],
    };
    const reconciled = reconcileExtrasForCleaningType(selection, "deep");
    expect(reconciled.movePackageLevel).toBeUndefined();
    expect(reconciled.addOnIds).toEqual(["inside_oven"]);
    expect(reconciled.specialRooms).toEqual(["game_room"]);
    expect(reconciled.quantifiedAddOns).toEqual([{ id: "sofa_cleaning", quantity: 2 }]);
    expect(reconcileExtrasForCleaningType(selection, "move")).toBe(selection);
  });

  it("reads the original wizard extras back from the saved snapshot input", () => {
    const input = base({
      addOnIds: ["inside_oven"],
      specialRooms: ["media_room"],
      quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 2 }],
      outdoorSelection: { porchSqFt: 80 },
    });
    expect(extrasSelectionFromSnapshotInput({ input })).toEqual({
      addOnIds: ["inside_oven"],
      specialRooms: ["media_room"],
      quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 2 }],
      outdoorSelection: { porchSqFt: 80 },
    });
    expect(extrasSelectionFromSnapshotInput(null)).toEqual({ addOnIds: [] });
  });

  it("detects any extras and explicit customization links", () => {
    expect(hasAnyExtras({ addOnIds: [] })).toBe(false);
    expect(hasAnyExtras({ addOnIds: [], outdoorSelection: {} })).toBe(false);
    expect(hasAnyExtras({ addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 1 }] })).toBe(true);
    expect(hasExplicitCustomizationParams({})).toBe(false);
    expect(hasExplicitCustomizationParams({ ref: "ABC" })).toBe(false);
    expect(hasExplicitCustomizationParams({ extras: "1" })).toBe(true);
    expect(hasExplicitCustomizationParams({ addOns: "inside_oven" })).toBe(true);
  });
});
