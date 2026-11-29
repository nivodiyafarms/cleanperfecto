import { describe, expect, it } from "vitest";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import type { CalculationInput } from "@/lib/pricing/types";
import { buildBookingPricingOptions } from "./build-booking-pricing-options";
import { resolveQuoteOfferAsOf } from "./resolve-quote-offer-as-of";

function baseInput(overrides: Partial<CalculationInput> = {}): CalculationInput {
  return {
    propertyKind: "home",
    cleaningType: "standard",
    condition: "light",
    sizeTier: "1br_1ba",
    rooms: { bedrooms: 1, fullBathrooms: 1, halfBathrooms: 0 },
    zip: "75056",
    frequency: "one_time",
    isPrepaidPackage: false,
    visitCount: 1,
    addOnIds: [],
    firstCleaningEligible: true,
    asOf: new Date("2026-11-15T12:00:00-06:00"),
    ...overrides,
  };
}

describe("resolveQuoteOfferAsOf", () => {
  it("returns a Date instance when asOf is already a Date", () => {
    const asOf = new Date("2026-11-15T18:00:00.000Z");
    const resolved = resolveQuoteOfferAsOf(baseInput({ asOf }));
    expect(resolved).toBeInstanceOf(Date);
    expect(resolved.toISOString()).toBe(asOf.toISOString());
  });

  it("revives an ISO string asOf from a jsonb-round-tripped pricing_snapshot", () => {
    const iso = "2026-11-15T18:00:00.000Z";
    const roundTripped = JSON.parse(JSON.stringify(baseInput({ asOf: new Date(iso) }))) as CalculationInput;
    expect(typeof roundTripped.asOf).toBe("string");
    const resolved = resolveQuoteOfferAsOf(roundTripped);
    expect(resolved.toISOString()).toBe(iso);
  });
});

describe("frozen quote offer across booking (requirement F)", () => {
  it("a November 25% quote keeps 25% when booking options are priced in December", () => {
    const quoteIssuedAt = new Date("2026-11-15T12:00:00-06:00");
    const bookingWallClock = new Date("2026-12-15T12:00:00-06:00");
    const input = baseInput({ asOf: quoteIssuedAt, firstCleaningEligible: true });

    // Simulate jsonb round-trip of the saved pricing_snapshot.input
    const frozenInput = JSON.parse(JSON.stringify(input)) as CalculationInput;
    const offerAsOf = resolveQuoteOfferAsOf(frozenInput);

    const options = buildBookingPricingOptions({
      baseInput: frozenInput,
      firstCleaningEligible: true,
      addOnIds: [],
      asOf: offerAsOf,
    });

    expect(options.normal.one_time.activeFirstCleaningOfferPercent).toBe(25);
    expect(options.normal.one_time.discountProgram).toBe("first_cleaning");

    // Contrast: evaluating at wall-clock December would be 20% — proving we did not reprice.
    const repriced = calculateEstimate({ ...input, asOf: bookingWallClock });
    expect(repriced.activeFirstCleaningOfferPercent).toBe(20);
  });

  it("a December 20% quote keeps 20% when booking options are priced in January", () => {
    const quoteIssuedAt = new Date("2026-12-15T12:00:00-06:00");
    const frozenInput = JSON.parse(
      JSON.stringify(baseInput({ asOf: quoteIssuedAt, firstCleaningEligible: true }))
    ) as CalculationInput;

    const options = buildBookingPricingOptions({
      baseInput: frozenInput,
      firstCleaningEligible: true,
      addOnIds: [],
      asOf: resolveQuoteOfferAsOf(frozenInput),
    });

    expect(options.normal.one_time.activeFirstCleaningOfferPercent).toBe(20);

    const january = calculateEstimate({
      ...baseInput({ asOf: new Date("2027-01-05T12:00:00-06:00"), firstCleaningEligible: true }),
    });
    expect(january.activeFirstCleaningOfferPercent).toBeNull();
  });

  it("a January quote has no first-cleaning offer", () => {
    const quoteIssuedAt = new Date("2027-01-05T12:00:00-06:00");
    const frozenInput = JSON.parse(
      JSON.stringify(baseInput({ asOf: quoteIssuedAt, firstCleaningEligible: true }))
    ) as CalculationInput;

    const options = buildBookingPricingOptions({
      baseInput: frozenInput,
      firstCleaningEligible: true,
      addOnIds: [],
      asOf: resolveQuoteOfferAsOf(frozenInput),
    });

    expect(options.normal.one_time.activeFirstCleaningOfferPercent).toBeNull();
    expect(options.normal.one_time.discountProgram).toBe("none");
  });

  it("returning customers never get the first-cleaning offer even with a November asOf", () => {
    const frozenInput = JSON.parse(
      JSON.stringify(baseInput({ asOf: new Date("2026-11-15T12:00:00-06:00") }))
    ) as CalculationInput;

    const options = buildBookingPricingOptions({
      baseInput: frozenInput,
      firstCleaningEligible: false,
      addOnIds: [],
      asOf: resolveQuoteOfferAsOf(frozenInput),
    });

    expect(options.normal.one_time.activeFirstCleaningOfferPercent).toBeNull();
    expect(options.normal.one_time.discountProgram).toBe("none");
  });
});
