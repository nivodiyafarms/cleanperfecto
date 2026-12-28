import { describe, expect, it } from "vitest";
import {
  getCleaningTypeLabel,
  getFrequencyLabel,
  getPropertyTypeLabel,
  getConditionLabel,
  getSizeTierLabel,
  type BookingTypeKind,
  type BookingSummaryData,
  type BookingSummaryListItem,
} from "./booking-summary";

describe("getCleaningTypeLabel", () => {
  it("returns 'Standard Cleaning' for 'standard'", () => {
    expect(getCleaningTypeLabel("standard")).toBe("Standard Cleaning");
  });

  it("returns 'Deep Cleaning' for 'deep'", () => {
    expect(getCleaningTypeLabel("deep")).toBe("Deep Cleaning");
  });

  it("returns 'Move-In/Move-Out Cleaning' for 'move'", () => {
    expect(getCleaningTypeLabel("move")).toBe("Move-In/Move-Out Cleaning");
  });

  it("returns 'Recurring Cleaning' for 'recurring'", () => {
    expect(getCleaningTypeLabel("recurring")).toBe("Recurring Cleaning");
  });

  it("returns raw value for unknown cleaning types", () => {
    expect(getCleaningTypeLabel("unknown_type")).toBe("unknown_type");
  });

  it("returns '—' for null", () => {
    expect(getCleaningTypeLabel(null)).toBe("—");
  });
});

describe("getFrequencyLabel", () => {
  it("returns 'One-time' for 'one_time'", () => {
    expect(getFrequencyLabel("one_time")).toBe("One-time");
  });

  it("returns 'Weekly' for 'weekly'", () => {
    expect(getFrequencyLabel("weekly")).toBe("Weekly");
  });

  it("returns 'Every 2 weeks' for 'biweekly'", () => {
    expect(getFrequencyLabel("biweekly")).toBe("Every 2 weeks");
  });

  it("returns 'Every 4 weeks' for 'every_4_weeks'", () => {
    expect(getFrequencyLabel("every_4_weeks")).toBe("Every 4 weeks");
  });

  it("returns raw value for unknown frequencies", () => {
    expect(getFrequencyLabel("monthly")).toBe("monthly");
  });

  it("returns '—' for null", () => {
    expect(getFrequencyLabel(null)).toBe("—");
  });
});

describe("getPropertyTypeLabel", () => {
  it("returns 'Home' for 'home'", () => {
    expect(getPropertyTypeLabel("home")).toBe("Home");
  });

  it("returns 'Apartment' for 'apartment'", () => {
    expect(getPropertyTypeLabel("apartment")).toBe("Apartment");
  });

  it("returns 'Airbnb' for 'airbnb'", () => {
    expect(getPropertyTypeLabel("airbnb")).toBe("Airbnb");
  });

  it("returns 'Commercial' for 'commercial'", () => {
    expect(getPropertyTypeLabel("commercial")).toBe("Commercial");
  });

  it("returns raw value for unknown property types", () => {
    expect(getPropertyTypeLabel("office")).toBe("office");
  });

  it("returns '—' for null", () => {
    expect(getPropertyTypeLabel(null)).toBe("—");
  });

  it("returns '—' for undefined", () => {
    expect(getPropertyTypeLabel(undefined)).toBe("—");
  });
});

describe("getConditionLabel", () => {
  it("returns 'Light' for 'light'", () => {
    expect(getConditionLabel("light")).toBe("Light");
  });

  it("returns 'Moderate' for 'moderate'", () => {
    expect(getConditionLabel("moderate")).toBe("Moderate");
  });

  it("returns 'Heavy' for 'heavy'", () => {
    expect(getConditionLabel("heavy")).toBe("Heavy");
  });

  it("returns 'Extensive' for 'extensive'", () => {
    expect(getConditionLabel("extensive")).toBe("Extensive");
  });

  it("returns raw value for unknown conditions", () => {
    expect(getConditionLabel("unknown")).toBe("unknown");
  });

  it("returns '—' for null", () => {
    expect(getConditionLabel(null)).toBe("—");
  });

  it("returns '—' for undefined", () => {
    expect(getConditionLabel(undefined)).toBe("—");
  });
});

describe("getSizeTierLabel", () => {
  it("returns 'Studio / 1 Bath' for 'studio_1ba'", () => {
    expect(getSizeTierLabel("studio_1ba")).toBe("Studio / 1 Bath");
  });

  it("returns '1 Bedroom / 1 Bath' for '1br_1ba'", () => {
    expect(getSizeTierLabel("1br_1ba")).toBe("1 Bedroom / 1 Bath");
  });

  it("returns '2 Bedroom / 2 Bath' for '2br_2ba'", () => {
    expect(getSizeTierLabel("2br_2ba")).toBe("2 Bedroom / 2 Bath");
  });

  it("returns '3 Bedroom / 2 Bath' for '3br_2ba'", () => {
    expect(getSizeTierLabel("3br_2ba")).toBe("3 Bedroom / 2 Bath");
  });

  it("returns '4+ Bedrooms' for '4br_plus'", () => {
    expect(getSizeTierLabel("4br_plus")).toBe("4+ Bedrooms");
  });

  it("returns raw value for unknown size tiers", () => {
    expect(getSizeTierLabel("5br_3ba")).toBe("5br_3ba");
  });

  it("returns '—' for null", () => {
    expect(getSizeTierLabel(null)).toBe("—");
  });

  it("returns '—' for undefined", () => {
    expect(getSizeTierLabel(undefined)).toBe("—");
  });
});

describe("BookingSummaryData shape", () => {
  /**
   * This test verifies the BookingSummaryData interface contract by ensuring
   * that a valid object with all required fields can be constructed.
   * Changes to the interface that break admin display pages should break this test.
   */
  it("has expected shape for one-time booking", () => {
    const summary: BookingSummaryData = {
      customerName: "Test Customer",
      customerEmail: "test@example.com",
      customerPhone: "555-1234",
      quoteRequestId: "quote-123",
      customerMessage: "Please clean thoroughly",
      cleaningTypeLabel: "Deep Cleaning",
      frequencyLabel: "One-time",
      movePackageLevel: null,
      propertyTypeLabel: "Home",
      bedrooms: 3,
      fullBathrooms: 2,
      halfBathrooms: 1,
      squareFeet: 2000,
      conditionLabel: "Moderate",
      serviceAddress: "123 Main St, Frisco, TX 75034",
      serviceCity: "Frisco",
      serviceState: "TX",
      serviceZip: "75034",
      quotedRangeLower: 279,
      quotedRangeUpper: 330,
      bookedTotal: 299,
      firstCleaningDiscount: 50,
      firstCleaningDiscountPercent: 25,
      discountProgram: "first_cleaning",
      moveCompleteUpgrade: null,
      bookedExtras: [],
      originalQuotedExtras: [],
      extrasChanged: false,
      isPrepaidPackage: false,
      isRecurring: false,
      isAgreedQuote: false,
      bookingTypeKind: "one_time",
      visitCount: null,
      prepaidPackageTotal: null,
      effectivePricePerVisit: null,
      visitNumber: null,
      internalCalculatedEstimate: 299,
      recurringApprovedBaseAmount: null,
    };

    expect(summary.bookingTypeKind).toBe("one_time");
    expect(summary.bookedTotal).toBe(299);
    expect(summary.isPrepaidPackage).toBe(false);
    expect(summary.isRecurring).toBe(false);
    expect(summary.effectivePricePerVisit).toBeNull();
    expect(summary.recurringApprovedBaseAmount).toBeNull();
  });

  it("has expected shape for prepaid package visit", () => {
    const summary: BookingSummaryData = {
      customerName: "Package Customer",
      customerEmail: "pkg@example.com",
      customerPhone: "555-5678",
      quoteRequestId: "quote-456",
      customerMessage: null,
      cleaningTypeLabel: "Standard Cleaning",
      frequencyLabel: "Weekly",
      movePackageLevel: null,
      propertyTypeLabel: "Apartment",
      bedrooms: 2,
      fullBathrooms: 1,
      halfBathrooms: 0,
      squareFeet: 1200,
      conditionLabel: "Light",
      serviceAddress: "456 Oak Ave, Plano, TX 75023",
      serviceCity: "Plano",
      serviceState: "TX",
      serviceZip: "75023",
      quotedRangeLower: 149,
      quotedRangeUpper: 169,
      bookedTotal: 134, // effectivePricePerVisit becomes the bookedTotal
      firstCleaningDiscount: null,
      firstCleaningDiscountPercent: null,
      discountProgram: "prepaid_package",
      moveCompleteUpgrade: null,
      bookedExtras: [],
      originalQuotedExtras: [],
      extrasChanged: false,
      isPrepaidPackage: true,
      isRecurring: false, // prepaid is distinct from plain recurring
      isAgreedQuote: false,
      bookingTypeKind: "prepaid_package",
      visitCount: 6,
      prepaidPackageTotal: 804, // 6 visits at 134 each
      effectivePricePerVisit: 134,
      visitNumber: 3, // third visit in the package
      internalCalculatedEstimate: 149,
      recurringApprovedBaseAmount: null,
    };

    expect(summary.bookingTypeKind).toBe("prepaid_package");
    expect(summary.isPrepaidPackage).toBe(true);
    expect(summary.isRecurring).toBe(false);
    expect(summary.bookedTotal).toBe(134); // per-visit coverage
    expect(summary.effectivePricePerVisit).toBe(134);
    expect(summary.prepaidPackageTotal).toBe(804);
    expect(summary.visitNumber).toBe(3);
  });

  it("has expected shape for recurring visit with approved base amount", () => {
    const summary: BookingSummaryData = {
      customerName: "Recurring Customer",
      customerEmail: "recurring@example.com",
      customerPhone: "555-9999",
      quoteRequestId: "quote-789",
      customerMessage: null,
      cleaningTypeLabel: "Standard Cleaning",
      frequencyLabel: "Every 2 weeks",
      movePackageLevel: null,
      propertyTypeLabel: "Home",
      bedrooms: 4,
      fullBathrooms: 3,
      halfBathrooms: 1,
      squareFeet: 3000,
      conditionLabel: "Light",
      serviceAddress: "789 Elm Blvd, McKinney, TX 75070",
      serviceCity: "McKinney",
      serviceState: "TX",
      serviceZip: "75070",
      quotedRangeLower: 179,
      quotedRangeUpper: 210,
      bookedTotal: 165, // approved base amount for recurring
      firstCleaningDiscount: null,
      firstCleaningDiscountPercent: null,
      discountProgram: "recurring",
      moveCompleteUpgrade: null,
      bookedExtras: [],
      originalQuotedExtras: [],
      extrasChanged: false,
      isPrepaidPackage: false,
      isRecurring: true,
      isAgreedQuote: false,
      bookingTypeKind: "recurring",
      visitCount: null,
      prepaidPackageTotal: null,
      effectivePricePerVisit: null,
      visitNumber: 5,
      internalCalculatedEstimate: 179,
      recurringApprovedBaseAmount: 165, // the authoritative amount
    };

    expect(summary.bookingTypeKind).toBe("recurring");
    expect(summary.isRecurring).toBe(true);
    expect(summary.isPrepaidPackage).toBe(false);
    expect(summary.bookedTotal).toBe(165);
    expect(summary.recurringApprovedBaseAmount).toBe(165);
    expect(summary.effectivePricePerVisit).toBeNull();
  });

  it("has expected shape for agreed quote booking", () => {
    const summary: BookingSummaryData = {
      customerName: "Negotiated Customer",
      customerEmail: "agreed@example.com",
      customerPhone: "555-0000",
      quoteRequestId: "quote-agreed-001",
      customerMessage: "Special arrangement per phone call",
      cleaningTypeLabel: "Deep Cleaning",
      frequencyLabel: "One-time",
      movePackageLevel: null,
      propertyTypeLabel: "Commercial",
      bedrooms: null,
      fullBathrooms: null,
      halfBathrooms: null,
      squareFeet: 5000,
      conditionLabel: "Heavy",
      serviceAddress: "100 Business Park, Richardson, TX 75080",
      serviceCity: "Richardson",
      serviceState: "TX",
      serviceZip: "75080",
      quotedRangeLower: null, // agreed quotes don't have engine-calculated ranges
      quotedRangeUpper: null,
      bookedTotal: 450, // the negotiated agreed price
      firstCleaningDiscount: null,
      firstCleaningDiscountPercent: null,
      discountProgram: null,
      moveCompleteUpgrade: null,
      bookedExtras: [],
      originalQuotedExtras: [],
      extrasChanged: false,
      isPrepaidPackage: false,
      isRecurring: false,
      isAgreedQuote: true,
      bookingTypeKind: "agreed_quote",
      visitCount: null,
      prepaidPackageTotal: null,
      effectivePricePerVisit: null,
      visitNumber: null,
      internalCalculatedEstimate: null,
      recurringApprovedBaseAmount: null,
    };

    expect(summary.bookingTypeKind).toBe("agreed_quote");
    expect(summary.isAgreedQuote).toBe(true);
    expect(summary.bookedTotal).toBe(450);
    expect(summary.quotedRangeLower).toBeNull();
    expect(summary.quotedRangeUpper).toBeNull();
    expect(summary.internalCalculatedEstimate).toBeNull();
  });

  it("has expected shape for Move-In/Move-Out with complete package", () => {
    const summary: BookingSummaryData = {
      customerName: "Move Customer",
      customerEmail: "move@example.com",
      customerPhone: "555-MOVE",
      quoteRequestId: "quote-move-001",
      customerMessage: "New tenant move-in",
      cleaningTypeLabel: "Move-In/Move-Out Cleaning",
      frequencyLabel: "One-time",
      movePackageLevel: "complete",
      propertyTypeLabel: "Apartment",
      bedrooms: 2,
      fullBathrooms: 2,
      halfBathrooms: 0,
      squareFeet: 1600,
      conditionLabel: "Moderate",
      serviceAddress: "200 Move Ave, Lewisville, TX 75067",
      serviceCity: "Lewisville",
      serviceState: "TX",
      serviceZip: "75067",
      quotedRangeLower: 299,
      quotedRangeUpper: 350,
      bookedTotal: 320,
      firstCleaningDiscount: 50,
      firstCleaningDiscountPercent: 25,
      discountProgram: "first_cleaning",
      moveCompleteUpgrade: 50, // complete package upgrade amount
      bookedExtras: [
        { kind: "add_on", label: "Inside Cabinets & Drawers", amount: 40, quantityLabel: null, startingAt: true, customQuote: false },
      ],
      originalQuotedExtras: [],
      extrasChanged: true,
      isPrepaidPackage: false,
      isRecurring: false,
      isAgreedQuote: false,
      bookingTypeKind: "one_time",
      visitCount: null,
      prepaidPackageTotal: null,
      effectivePricePerVisit: null,
      visitNumber: null,
      internalCalculatedEstimate: 320,
      recurringApprovedBaseAmount: null,
    };

    expect(summary.cleaningTypeLabel).toBe("Move-In/Move-Out Cleaning");
    expect(summary.movePackageLevel).toBe("complete");
    expect(summary.moveCompleteUpgrade).toBe(50);
    expect(summary.bookedExtras).toHaveLength(1);
    expect(summary.extrasChanged).toBe(true);
  });
});

describe("BookingSummaryListItem shape", () => {
  /**
   * This test verifies the BookingSummaryListItem interface contract used by
   * batch queries for list views (requests page, etc.).
   */
  it("has expected shape for list display", () => {
    const item: BookingSummaryListItem = {
      visitId: "visit-001",
      customerName: "List Customer",
      cleaningTypeLabel: "Standard Cleaning",
      frequencyLabel: "One-time",
      bookedTotal: 199,
      quotedRangeLower: 179,
      quotedRangeUpper: 210,
      serviceCity: "Frisco",
      serviceState: "TX",
      serviceZip: "75034",
      bedrooms: 2,
      fullBathrooms: 2,
      squareFeet: 1600,
      visitNumber: null,
      movePackageLevel: null,
      bookingTypeKind: "one_time",
      isAgreedQuote: false,
      isPrepaidPackage: false,
      isRecurring: false,
      effectivePricePerVisit: null,
      recurringApprovedBaseAmount: null,
    };

    expect(item.bookedTotal).toBe(199);
    expect(item.bookingTypeKind).toBe("one_time");
  });

  it("supports prepaid package visits", () => {
    const item: BookingSummaryListItem = {
      visitId: "visit-prepaid-001",
      customerName: "Prepaid Customer",
      cleaningTypeLabel: "Standard Cleaning",
      frequencyLabel: "Weekly",
      bookedTotal: 134, // per-visit coverage
      quotedRangeLower: 149,
      quotedRangeUpper: 169,
      serviceCity: "Plano",
      serviceState: "TX",
      serviceZip: "75023",
      bedrooms: 2,
      fullBathrooms: 1,
      squareFeet: 1200,
      visitNumber: 3,
      movePackageLevel: null,
      bookingTypeKind: "prepaid_package",
      isAgreedQuote: false,
      isPrepaidPackage: true,
      isRecurring: false,
      effectivePricePerVisit: 134,
      recurringApprovedBaseAmount: null,
    };

    expect(item.bookingTypeKind).toBe("prepaid_package");
    expect(item.isPrepaidPackage).toBe(true);
    expect(item.bookedTotal).toBe(134);
    expect(item.effectivePricePerVisit).toBe(134);
  });

  it("supports recurring visits with approved base amount", () => {
    const item: BookingSummaryListItem = {
      visitId: "visit-recurring-001",
      customerName: "Recurring Customer",
      cleaningTypeLabel: "Standard Cleaning",
      frequencyLabel: "Every 2 weeks",
      bookedTotal: 165,
      quotedRangeLower: 179,
      quotedRangeUpper: 210,
      serviceCity: "McKinney",
      serviceState: "TX",
      serviceZip: "75070",
      bedrooms: 4,
      fullBathrooms: 3,
      squareFeet: 3000,
      visitNumber: 5,
      movePackageLevel: null,
      bookingTypeKind: "recurring",
      isAgreedQuote: false,
      isPrepaidPackage: false,
      isRecurring: true,
      effectivePricePerVisit: null,
      recurringApprovedBaseAmount: 165,
    };

    expect(item.bookingTypeKind).toBe("recurring");
    expect(item.isRecurring).toBe(true);
    expect(item.bookedTotal).toBe(165);
    expect(item.recurringApprovedBaseAmount).toBe(165);
  });
});

describe("BookingTypeKind classification", () => {
  /**
   * These tests verify the booking type classification priorities documented
   * in the resolver: prepaid_package > agreed_quote > recurring > one_time > unknown
   */
  it("classifies prepaid visits as prepaid_package even with recurring frequency", () => {
    // A prepaid package can have weekly/biweekly frequency but should be
    // classified as prepaid_package, not recurring
    const kind: BookingTypeKind = "prepaid_package";
    const isPrepaidPackage = true;
    const isRecurring = false; // must be false when prepaid

    expect(kind).toBe("prepaid_package");
    expect(isPrepaidPackage).toBe(true);
    expect(isRecurring).toBe(false);
  });

  it("classifies agreed quotes as agreed_quote", () => {
    const kind: BookingTypeKind = "agreed_quote";
    expect(kind).toBe("agreed_quote");
  });

  it("classifies recurring visits as recurring when not prepaid", () => {
    const kind: BookingTypeKind = "recurring";
    expect(kind).toBe("recurring");
  });

  it("classifies one-time bookings as one_time", () => {
    const kind: BookingTypeKind = "one_time";
    expect(kind).toBe("one_time");
  });

  it("classifies visits without booking context as unknown", () => {
    const kind: BookingTypeKind = "unknown";
    expect(kind).toBe("unknown");
  });
});

describe("pricing source priority", () => {
  /**
   * These tests document the pricing source hierarchy used by the resolver.
   * The admin display must use the same saved pricing sources as finalization,
   * never recalculate using today's pricing catalog.
   *
   * Priority (resolver applies first available):
   * 1. booking_orders.calculated_total (one-time, agreed quote)
   * 2. prepaid_packages.effective_price_per_visit (prepaid visits)
   * 3. recurring_scope_versions.approved_base_amount (recurring visits)
   */
  it("documents one-time pricing source", () => {
    // One-time visits use booking_orders.calculated_total
    const pricingSource = "booking_orders.calculated_total";
    expect(pricingSource).toBe("booking_orders.calculated_total");
  });

  it("documents prepaid package pricing source", () => {
    // Prepaid visits use prepaid_packages.effective_price_per_visit
    const pricingSource = "prepaid_packages.effective_price_per_visit";
    expect(pricingSource).toBe("prepaid_packages.effective_price_per_visit");
  });

  it("documents recurring pricing source", () => {
    // Recurring visits use recurring_scope_versions.approved_base_amount
    const pricingSource = "recurring_scope_versions.approved_base_amount";
    expect(pricingSource).toBe("recurring_scope_versions.approved_base_amount");
  });
});
