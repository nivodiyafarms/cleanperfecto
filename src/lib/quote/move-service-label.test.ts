import { describe, expect, it } from "vitest";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import type { CalculationInput } from "@/lib/pricing/types";
import { extrasLinesFromSnapshot } from "./extras-lines";
import {
  formatAdminCompleteMoveLevelLine,
  formatCleaningServiceLabel,
  isConfiguredCompleteUpgradeAmount,
  moveLevelFromSnapshot,
} from "./move-service-label";

function moveInput(overrides: Partial<CalculationInput> = {}): CalculationInput {
  return {
    propertyKind: "home",
    cleaningType: "move",
    condition: "light",
    sizeTier: "3br_2ba",
    rooms: { bedrooms: 3, fullBathrooms: 2, halfBathrooms: 0 },
    zip: "75056",
    squareFeet: 1800,
    frequency: "one_time",
    isPrepaidPackage: false,
    visitCount: 1,
    addOnIds: [],
    movePackageLevel: "complete",
    moveDirection: "move_out",
    firstCleaningEligible: false,
    asOf: new Date("2026-12-15T18:00:00Z"),
    ...overrides,
  };
}

describe("formatCleaningServiceLabel", () => {
  it("shows Complete exactly once as the move service LEVEL with inclusions", () => {
    expect(
      formatCleaningServiceLabel({
        cleaningType: "move",
        moveDirection: "move_out",
        movePackageLevel: "complete",
      })
    ).toBe(
      "Move-Out Cleaning — Complete (includes refrigerator, oven, and inside cabinets / kitchen appliances)"
    );
    expect(
      formatCleaningServiceLabel({
        cleaningType: "move",
        moveDirection: "move_in",
        movePackageLevel: "complete",
      })
    ).toContain("Move-In Cleaning — Complete");
  });

  it("short admin label is Move-Out Cleaning — Complete (Complete once, no · Complete suffix needed)", () => {
    const short = formatCleaningServiceLabel({
      cleaningType: "move",
      moveDirection: "move_out",
      movePackageLevel: "complete",
      includeCompleteNote: false,
    });
    expect(short).toBe("Move-Out Cleaning — Complete");
    expect(short.match(/Complete/g)?.length).toBe(1);
  });

  it("labels Basic move level for both directions", () => {
    expect(
      formatCleaningServiceLabel({
        cleaningType: "move",
        moveDirection: "move_out",
        movePackageLevel: "basic",
      })
    ).toBe("Move-Out Cleaning — Basic");
  });

  it("leaves non-move cleaning types unchanged", () => {
    expect(formatCleaningServiceLabel({ cleaningType: "standard" })).toBe("Standard Cleaning");
    expect(formatCleaningServiceLabel({ cleaningType: "deep" })).toBe("Deep Cleaning");
  });
});

describe("formatAdminCompleteMoveLevelLine", () => {
  it("shows +$65 as the Complete level price (included) when configured", () => {
    expect(
      formatAdminCompleteMoveLevelLine({ moveDirection: "move_out", upgradeAmount: 65 })
    ).toBe("Complete move-out level: +$65.00 (included)");
    expect(
      formatAdminCompleteMoveLevelLine({ moveDirection: "move_in", upgradeAmount: 65 })
    ).toBe("Complete move-in level: +$65.00 (included)");
  });

  it("never shows +$— or +$0.00 (included) when upgrade is not configured", () => {
    expect(formatAdminCompleteMoveLevelLine({ moveDirection: "move_out", upgradeAmount: null })).toBe(
      "Complete move-out level: Requires review"
    );
    expect(formatAdminCompleteMoveLevelLine({ moveDirection: "move_out", upgradeAmount: 0 })).toBe(
      "Complete move-out level: Requires review"
    );
    expect(formatAdminCompleteMoveLevelLine({ moveDirection: "move_in", upgradeAmount: null })).toBe(
      "Complete move-in level: Requires review"
    );

    for (const amount of [null, 0, -1, Number.NaN]) {
      const line = formatAdminCompleteMoveLevelLine({
        moveDirection: "move_out",
        upgradeAmount: amount as number | null,
      });
      expect(line).not.toMatch(/\+\$—/);
      expect(line).not.toMatch(/\+\$0\.00/);
      expect(line).toContain("Requires review");
    }
  });

  it("shows Included in agreed price when confirmed and upgrade is not configured", () => {
    expect(
      formatAdminCompleteMoveLevelLine({
        moveDirection: "move_out",
        upgradeAmount: null,
        includedInAgreedPrice: true,
      })
    ).toBe("Complete move-out level: Included in agreed price");
    expect(
      formatAdminCompleteMoveLevelLine({
        moveDirection: "move_out",
        upgradeAmount: 0,
        includedInAgreedPrice: true,
      })
    ).toBe("Complete move-out level: Included in agreed price");
  });

  it("still prefers the configured dollar amount over the agreed-price wording", () => {
    expect(
      formatAdminCompleteMoveLevelLine({
        moveDirection: "move_out",
        upgradeAmount: 65,
        includedInAgreedPrice: true,
      })
    ).toBe("Complete move-out level: +$65.00 (included)");
  });
});

describe("isConfiguredCompleteUpgradeAmount", () => {
  it("requires a finite positive amount", () => {
    expect(isConfiguredCompleteUpgradeAmount(65)).toBe(true);
    expect(isConfiguredCompleteUpgradeAmount(0)).toBe(false);
    expect(isConfiguredCompleteUpgradeAmount(null)).toBe(false);
    expect(isConfiguredCompleteUpgradeAmount(undefined)).toBe(false);
  });
});

describe("Complete move level is not an extras line", () => {
  it("extrasLinesFromSnapshot omits Complete package and folded interiors for a real Complete estimate", () => {
    const input = moveInput({ addOnIds: ["inside_oven", "inside_refrigerator"] });
    const result = calculateEstimate(input);
    expect(result.movePackageLevel).toBe("complete");
    expect(typeof result.moveCompleteUpgrade).toBe("number");
    expect(result.moveCompleteUpgrade).toBeGreaterThan(0);

    const extras = extrasLinesFromSnapshot({ input, result });
    expect(extras.some((line) => line.kind === "move_package")).toBe(false);
    expect(extras.some((line) => line.kind === "included")).toBe(false);
    expect(extras.some((line) => /Complete Move/i.test(line.label))).toBe(false);
    expect(extras).toHaveLength(0);

    const level = moveLevelFromSnapshot({ input, result });
    expect(level.movePackageLevel).toBe("complete");
    expect(level.moveDirection).toBe("move_out");
    expect(level.moveCompleteUpgrade).toBe(result.moveCompleteUpgrade);

    const customerService = formatCleaningServiceLabel(level);
    expect(customerService).toContain("Move-Out Cleaning — Complete");
    expect(customerService).not.toMatch(/\$65/);

    const adminLevel = formatAdminCompleteMoveLevelLine({
      moveDirection: level.moveDirection,
      upgradeAmount: level.moveCompleteUpgrade,
    });
    expect(adminLevel).toMatch(/\+\$\d+\.\d\d \(included\)/);
  });

  it("moveLevelFromSnapshot treats upgrade 0 as unconfigured (null) for display", () => {
    const level = moveLevelFromSnapshot({
      input: { cleaningType: "move", moveDirection: "move_out", movePackageLevel: "complete" },
      result: { movePackageLevel: "complete", moveCompleteUpgrade: 0 },
    });
    expect(level.moveCompleteUpgrade).toBeNull();
    expect(
      formatAdminCompleteMoveLevelLine({
        moveDirection: level.moveDirection,
        upgradeAmount: level.moveCompleteUpgrade,
      })
    ).toBe("Complete move-out level: Requires review");
  });
});
