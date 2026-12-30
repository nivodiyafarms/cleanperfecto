import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import { resolveCustomerBookingPrice } from "@/lib/pricing/customer-booking-price";
import { resolveAdminPricingBreakdown } from "@/lib/admin/financial-visibility";

describe("AdminPricingBreakdownPanel wiring", () => {
  it("BookingSummary renders the admin-only breakdown panel", () => {
    const source = readFileSync(join(process.cwd(), "src/components/admin/BookingSummary.tsx"), "utf8");
    expect(source).toContain("AdminPricingBreakdownPanel");
    expect(source).toContain("data.pricingBreakdown");
  });

  it("panel title is admin-only and starts collapsed", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/admin/AdminPricingBreakdown.tsx"),
      "utf8"
    );
    expect(source).toContain("How this price was calculated — Admin only");
    expect(source).toContain("defaultOpen = false");
  });

  it("customer-facing estimate components do not import the admin breakdown", () => {
    for (const rel of [
      "src/components/quote-wizard/EstimateResult.tsx",
      "src/lib/instant-quote/email/build-customer-email.ts",
      "src/components/booking/BookingPaymentClient.tsx",
    ]) {
      const source = readFileSync(join(process.cwd(), rel), "utf8");
      expect(source).not.toContain("AdminPricingBreakdown");
      expect(source).not.toContain("resolveAdminPricingBreakdown");
      expect(source).not.toContain("How this price was calculated");
    }
  });
});

describe("displayed amount versus finalization amount (LJAMARRO-style)", () => {
  it("customer booking price stays at range upper while internal total is calculatedTotal", () => {
    const result = calculateEstimate({
      propertyKind: "home",
      cleaningType: "move",
      condition: "moderate",
      sizeTier: "4br_plus",
      rooms: { bedrooms: 4, fullBathrooms: 3, halfBathrooms: 0 },
      squareFeet: 2500,
      zip: "75056",
      frequency: "one_time",
      isPrepaidPackage: false,
      visitCount: 1,
      addOnIds: [],
      movePackageLevel: "complete",
      moveDirection: "move_out",
      firstCleaningEligible: true,
      asOf: new Date("2026-12-15T12:00:00-06:00"),
    });

    const customerPrice = resolveCustomerBookingPrice(result);
    const breakdown = resolveAdminPricingBreakdown({
      result,
      customerBookingPrice: customerPrice,
    });

    expect(result.calculatedTotal).toBeCloseTo(403.2);
    expect(customerPrice).toBe(435);
    // Finalize & Send baseline uses the customer booking price (435), not 403.20.
    expect(breakdown.customerBookingPrice).toBe(435);
    expect(breakdown.internalCalculatedTotal).toBeCloseTo(403.2);
    expect(breakdown.lines.find((l) => l.key === "move_floor")?.label).toBe(
      "Move-In/Move-Out minimum (equivalent Deep Cleaning)"
    );
  });
});
