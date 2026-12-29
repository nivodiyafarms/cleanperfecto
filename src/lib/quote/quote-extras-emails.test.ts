import { describe, expect, it } from "vitest";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import type { CalculationInput } from "@/lib/pricing/types";
import { buildInstantQuoteEmailDetails } from "@/lib/instant-quote/email/build-email-details";
import { buildInstantQuoteAdminEmail } from "@/lib/instant-quote/email/build-admin-email";
import { buildInstantQuoteCustomerEmail } from "@/lib/instant-quote/email/build-customer-email";
import type { SubmitInstantQuoteResult } from "@/lib/instant-quote/submit-instant-quote";
import type { InstantQuoteRawInput } from "@/lib/instant-quote/types";
import { buildNormalBookingAdminEmail } from "@/lib/booking/email/build-normal-booking-admin-email";
import { buildNormalBookingCustomerEmail } from "@/lib/booking/email/build-normal-booking-customer-email";
import type { BookingEmailDetails } from "@/lib/booking/email/booking-email-details";
import type { BookingOrderRow } from "@/lib/booking/types";

type OkResult = Extract<SubmitInstantQuoteResult, { ok: true }>;

const input: CalculationInput = {
  propertyKind: "home",
  cleaningType: "standard",
  condition: "light",
  sizeTier: "3br_2ba",
  rooms: { bedrooms: 3, fullBathrooms: 2, halfBathrooms: 0 },
  zip: "75035",
  frequency: "one_time",
  isPrepaidPackage: false,
  visitCount: 1,
  addOnIds: ["inside_oven"],
  specialRooms: ["media_room", "game_room"],
  quantifiedAddOns: [
    { id: "sofa_cleaning", quantity: 3 },
    { id: "interior_window_detailing", quantity: 4 },
  ],
  outdoorSelection: { garageCars: 2 },
  firstCleaningEligible: false,
  asOf: new Date("2026-12-15T18:00:00Z"),
};

const rawInput: InstantQuoteRawInput = {
  propertyType: "home",
  cleaningType: "standard",
  condition: "light",
  rooms: { bedrooms: 3, fullBathrooms: 2, halfBathrooms: 0 },
  frequency: "one_time",
  isPrepaidPackage: false,
  visitCount: 1,
  addOnIds: ["inside_oven"],
  name: "Jane Customer",
  phone: "469-555-0100",
  email: "jane@example.com",
  serviceAddress: { line1: "123 Main St", city: "Frisco", state: "TX", zip: "75035" },
};

function okResult(snapshotInput: CalculationInput): OkResult {
  const result = calculateEstimate(snapshotInput);
  return {
    ok: true,
    quoteId: "22222222-2222-2222-2222-222222222222",
    customerId: "customer-1",
    identityConflict: false,
    estimateType: "instant_range",
    calculatedTotal: result.calculatedTotal,
    range: result.range,
    hasStartingAtPricing: result.hasStartingAtPricing,
    prepaidPackageTotal: result.prepaidPackageTotal,
    effectivePricePerVisit: result.effectivePricePerVisit,
    firstCleaningOfferApplied: false,
    firstCleaningOfferPercent: null,
    firstCleaningDiscountAmount: null,
    regularRange: null,
    manualReviewRequired: false,
    manualReviewReasons: [],
    minimumServiceTotalApplied: result.minimumServiceTotalApplied,
    movePackageLevel: result.movePackageLevel,
    moveCompleteUpgradeConfigured: result.moveCompleteUpgradeConfigured,
    quantifiedAddOns: result.quantifiedAddOns,
    pricingSnapshot: { input: snapshotInput, result },
  };
}

const ALL_EXTRAS = [/Oven/, /Media/, /Game Room/, /3 seats/, /4 panes/, /Garage/];

describe("quote emails itemize every selected extra", () => {
  it("owner and customer quote emails list classic add-ons, Media/Game Room, sofa, windows, outdoor", () => {
    const details = buildInstantQuoteEmailDetails(rawInput, okResult(input), { input, result: calculateEstimate(input) });
    const admin = buildInstantQuoteAdminEmail(details);
    const customer = buildInstantQuoteCustomerEmail(details);
    for (const pattern of ALL_EXTRAS) {
      expect(admin.text).toMatch(pattern);
      expect(admin.html).toMatch(pattern);
      expect(customer.text).toMatch(pattern);
      expect(customer.html).toMatch(pattern);
    }
    expect(customer.text).toContain("Included in your price:");
    expect(customer.text).toContain("All items listed above are already included in your total.");
  });

  it("shows None only when no extras were chosen", () => {
    const none = { ...input, addOnIds: [], specialRooms: undefined, quantifiedAddOns: undefined, outdoorSelection: undefined };
    const details = buildInstantQuoteEmailDetails(rawInput, okResult(none), { input: none, result: calculateEstimate(none) });
    expect(buildInstantQuoteAdminEmail(details).text).toMatch(/--- Add-ons ---\nNone/);
    expect(buildInstantQuoteCustomerEmail(details).text).toMatch(/Optional extras:\n- None/);
  });

  it("Complete move level is on the Cleaning service line, not under extras; customer has no $65", () => {
    const moveInput: CalculationInput = {
      ...input,
      cleaningType: "move",
      squareFeet: 1800,
      movePackageLevel: "complete",
      moveDirection: "move_out",
      addOnIds: [],
      specialRooms: undefined,
      quantifiedAddOns: undefined,
      outdoorSelection: undefined,
    };
    const result = calculateEstimate(moveInput);
    expect(result.movePackageLevel).toBe("complete");
    expect(typeof result.moveCompleteUpgrade).toBe("number");
    expect(result.range).not.toBeNull();

    const moveRaw = { ...rawInput, cleaningType: "move" as const, moveDirection: "move_out" as const };
    const details = buildInstantQuoteEmailDetails(moveRaw, okResult(moveInput), {
      input: moveInput,
      result,
    });
    const customer = buildInstantQuoteCustomerEmail(details);
    const admin = buildInstantQuoteAdminEmail(details);

    // Main customer price is still the range upper bound.
    expect(customer.text).toContain(`$${result.range!.upper}`);
    expect(customer.text).toContain("Cleaning: Move-Out Cleaning — Complete");
    expect(customer.text).toMatch(/includes refrigerator, oven/);
    expect(customer.text).not.toContain("Included in your price:");
    expect(customer.text).not.toContain("Complete Move-In/Move-Out package");
    expect(customer.text).not.toMatch(/\$65/);
    expect(customer.text).toMatch(/Optional extras:\n- None/);

    // Admin: Complete as service level with +$xx (included), not under Add-ons
    expect(admin.text).toContain("Cleaning type: Move-Out Cleaning — Complete");
    expect(admin.text).toMatch(/Complete move-out level: \+\$\d+\.\d\d \(included\)/);
    expect(admin.text).not.toMatch(/--- Add-ons ---\nComplete Move/);
    expect(admin.text).toMatch(/--- Add-ons ---\nNone/);
  });

  it("priced add-ons stay under Included in your price; Complete stays on the service line", () => {
    const mixedInput: CalculationInput = {
      ...input,
      cleaningType: "move",
      squareFeet: 1800,
      movePackageLevel: "complete",
      moveDirection: "move_out",
      addOnIds: ["inside_oven", "carpet_shampooing"],
      specialRooms: undefined,
      quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 3 }],
      outdoorSelection: undefined,
    };
    const result = calculateEstimate(mixedInput);
    const details = buildInstantQuoteEmailDetails(
      { ...rawInput, cleaningType: "move", moveDirection: "move_out" },
      okResult(mixedInput),
      { input: mixedInput, result }
    );
    const customer = buildInstantQuoteCustomerEmail(details);
    const admin = buildInstantQuoteAdminEmail(details);

    expect(customer.text).toContain("Cleaning: Move-Out Cleaning — Complete");
    expect(customer.text).not.toContain("Complete Move-In/Move-Out package");
    expect(customer.text).toContain("Included in your price:");
    expect(customer.text).toMatch(/3 seats[\s\S]*\$\d+\.\d\d/);
    // Oven is folded into Complete — not a separate customer extra
    expect(customer.text).not.toMatch(/Oven[\s\S]*\$\d+\.\d\d/);
    expect(customer.text).toContain("Additional services requiring a separate quote:");
    expect(customer.text).toMatch(/Carpet|custom quote/i);

    expect(admin.text).toMatch(/Complete move-out level: \+\$\d+\.\d\d \(included\)/);
    expect(admin.text).not.toMatch(/--- Add-ons ---\n[^\n]*Complete Move/);
  });

  it("manual-review (no total) keeps Complete on the service line and does not claim extras are included", () => {
    const moveInput: CalculationInput = {
      ...input,
      cleaningType: "move",
      squareFeet: 1800,
      movePackageLevel: "complete",
      moveDirection: "move_out",
      addOnIds: ["inside_oven", "carpet_shampooing"],
      specialRooms: undefined,
      quantifiedAddOns: undefined,
      outdoorSelection: undefined,
      zip: "99999", // forces manual review / no automatic total
    };
    const result = calculateEstimate(moveInput);
    expect(result.estimateType).toBe("manual-review");
    expect(result.range).toBeNull();

    const details = buildInstantQuoteEmailDetails(
      {
        ...rawInput,
        cleaningType: "move",
        moveDirection: "move_out",
        serviceAddress: { ...rawInput.serviceAddress, zip: "99999" },
      },
      {
        ...okResult(moveInput),
        estimateType: "manual_review",
        range: null,
        calculatedTotal: result.calculatedTotal,
        manualReviewRequired: true,
        manualReviewReasons: result.manualReviewReasons as OkResult["manualReviewReasons"],
      },
      { input: moveInput, result }
    );
    const customer = buildInstantQuoteCustomerEmail(details);

    expect(customer.text).toContain("Cleaning: Move-Out Cleaning — Complete");
    expect(customer.text).not.toContain("Complete Move-In/Move-Out package");
    expect(customer.text).not.toContain("Included in your price:");
    expect(customer.text).not.toContain("All items listed above are already included in your total.");
    // Remaining custom-quote items only (oven folded into Complete)
    expect(customer.text).toContain("Additional services requiring a separate quote:");
    expect(customer.html).not.toContain("Included in your price");
    expect(customer.html).not.toContain("already included in your total");
  });
});

function bookingDetails(snapshotInput: CalculationInput): BookingEmailDetails {
  const result = calculateEstimate(snapshotInput);
  const bookingOrder = {
    id: "booking_1",
    customerId: "customer_1",
    quoteRequestId: "quote_1",
    clientRequestId: "req_1",
    bookingType: "normal",
    cleaningType: "standard",
    frequency: "one_time",
    visitCount: 1,
    status: "pending_confirmation",
    paymentAuthorizationAcceptedAt: new Date().toISOString(),
    pricingVersion: "test",
    pricingSnapshot: { input: snapshotInput, result },
    calculatedTotal: result.range?.upper ?? result.calculatedTotal,
    displayRangeLower: result.range?.lower ?? null,
    displayRangeUpper: result.range?.upper ?? null,
    prepaidPackageTotal: null,
    effectivePricePerVisit: null,
    hasStartingAtPricing: false,
    manualReviewReasons: [],
    selectedAddOnIds: snapshotInput.addOnIds,
    serviceAddressLine1: "1 Test Ave",
    serviceAddressLine2: null,
    serviceCity: "Frisco",
    serviceState: "TX",
    serviceAddressIdentity: "x",
    requestedDate: "2026-12-22",
    requestedTimeWindow: null,
    requestedStartTime: "10:00",
    cancellationPolicyVersion: "v",
    paymentAuthorizationTextSnapshot: "pay",
    consentVersionId: "v",
    cancellationPolicyTextSnapshot: "c",
  } as unknown as BookingOrderRow;
  return { bookingOrder, customerName: "Jamie Customer", customerEmail: "j@example.com", customerPhone: null, cardOnFile: false };
}

describe("booking emails reflect the final booked selection", () => {
  it("owner and customer booking emails itemize classic add-ons, rooms, sofa, windows, outdoor", () => {
    const details = bookingDetails(input);
    const admin = buildNormalBookingAdminEmail(details);
    const customer = buildNormalBookingCustomerEmail(details);
    for (const pattern of ALL_EXTRAS) {
      expect(admin.text).toMatch(pattern);
      expect(admin.html).toMatch(pattern);
      expect(customer.text).toMatch(pattern);
      expect(customer.html).toMatch(pattern);
    }
    expect(customer.text).toContain("Included in your price:");
    expect(customer.text).toContain("All items listed above are already included in your total.");
  });

  it("shows None when the booking has no extras", () => {
    const none = { ...input, addOnIds: [], specialRooms: undefined, quantifiedAddOns: undefined, outdoorSelection: undefined };
    expect(buildNormalBookingCustomerEmail(bookingDetails(none)).text).toMatch(/Optional extras:\n- None/);
    expect(buildNormalBookingAdminEmail(bookingDetails(none)).text).toMatch(/Optional extras \(as booked\) ---\nNone/);
  });

  it("customer booking email puts Complete on the Cleaning line; admin shows +$ level", () => {
    const moveInput: CalculationInput = {
      ...input,
      cleaningType: "move",
      squareFeet: 1800,
      movePackageLevel: "complete",
      moveDirection: "move_out",
      addOnIds: ["inside_oven"],
      specialRooms: undefined,
      quantifiedAddOns: undefined,
      outdoorSelection: undefined,
    };
    const details = bookingDetails({ ...moveInput, cleaningType: "move" });
    details.bookingOrder.cleaningType = "move";
    const customer = buildNormalBookingCustomerEmail(details);
    const admin = buildNormalBookingAdminEmail(details);

    expect(customer.text).toContain("Cleaning:");
    expect(customer.text).toContain("Move-Out Cleaning — Complete");
    expect(customer.text).not.toContain("Complete Move-In/Move-Out package");
    expect(customer.text).not.toMatch(/\$65/);
    // Oven folded into Complete — no extras section content beyond None
    expect(customer.text).toMatch(/Optional extras:\n- None/);

    expect(admin.text).toContain("Cleaning type: Move-Out Cleaning — Complete");
    expect(admin.text).toMatch(/Complete move-out level: \+\$\d+\.\d\d \(included\)/);
    expect(admin.text).toMatch(/Optional extras \(as booked\) ---\nNone/);
  });
});
