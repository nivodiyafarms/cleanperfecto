import { describe, expect, it } from "vitest";
import { mapAdminQuoteBookingTotals, quoteDisplayAmount } from "./quotes";

describe("mapAdminQuoteBookingTotals", () => {
  it("preserves prepaid package total for Linked bookings display while exposing savedBookingTotal separately", () => {
    const totals = mapAdminQuoteBookingTotals({
      prepaid_package_total: 804,
      display_range_upper: 169,
      calculated_total: 134,
    });
    // Existing production display for Linked bookings / comparisons
    expect(totals.calculatedTotal).toBe(804);
    expect(quoteDisplayAmount({
      prepaid_package_total: 804,
      display_range_upper: 169,
      calculated_total: 134,
    })).toBe(804);
    // Separate field for the one-time Booked total row (not used for prepaid)
    expect(totals.savedBookingTotal).toBe(134);
  });

  it("one-time bookings use calculated_total for both fields when no prepaid/package total exists", () => {
    const totals = mapAdminQuoteBookingTotals({
      prepaid_package_total: null,
      display_range_upper: 460,
      calculated_total: 435,
    });
    // Display amount prefers range upper when no prepaid total
    expect(totals.calculatedTotal).toBe(460);
    expect(totals.savedBookingTotal).toBe(435);
  });

  it("falls back to calculated_total when only that field is present", () => {
    const totals = mapAdminQuoteBookingTotals({
      prepaid_package_total: null,
      display_range_upper: null,
      calculated_total: 299,
    });
    expect(totals.calculatedTotal).toBe(299);
    expect(totals.savedBookingTotal).toBe(299);
  });
});
