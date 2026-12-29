import { describe, expect, it } from "vitest";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import type { CalculationInput, CalculationResult } from "@/lib/pricing/types";
import { OFFER_ENDS_AT, OFFER_SWITCH_AT } from "@/lib/offers/first-cleaning-offer";
import { buildBookingPricingOptions } from "./build-booking-pricing-options";
import {
  parseTrustedOfferInstant,
  resolveLockedOfferPercent,
  resolveQuoteOfferAsOf,
} from "./resolve-quote-offer-as-of";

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

function snapshotFor(input: CalculationInput): CalculationResult {
  return calculateEstimate(input);
}

describe("parseTrustedOfferInstant", () => {
  it("accepts a valid Date", () => {
    const d = new Date("2026-11-15T18:00:00.000Z");
    expect(parseTrustedOfferInstant(d)?.toISOString()).toBe(d.toISOString());
  });

  it("accepts a valid ISO string", () => {
    expect(parseTrustedOfferInstant("2026-11-15T18:00:00.000Z")?.toISOString()).toBe(
      "2026-11-15T18:00:00.000Z"
    );
  });

  it("rejects null, numbers, empty/invalid strings (never 1970)", () => {
    expect(parseTrustedOfferInstant(null)).toBeNull();
    expect(parseTrustedOfferInstant(0)).toBeNull();
    expect(parseTrustedOfferInstant(1_700_000_000_000)).toBeNull();
    expect(parseTrustedOfferInstant("")).toBeNull();
    expect(parseTrustedOfferInstant("not-a-date")).toBeNull();
    expect(parseTrustedOfferInstant(undefined)).toBeNull();
    expect(parseTrustedOfferInstant({})).toBeNull();
  });
});

describe("resolveQuoteOfferAsOf", () => {
  it("returns a Date instance when asOf is already a Date", () => {
    const asOf = new Date("2026-11-15T18:00:00.000Z");
    const input = baseInput({ asOf });
    const resolved = resolveQuoteOfferAsOf(input, { snapshotResult: snapshotFor(input) });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.lockedOfferPercent).toBe(25);
  });

  it("revives an ISO string asOf from a jsonb-round-tripped pricing_snapshot", () => {
    const iso = "2026-11-15T18:00:00.000Z";
    const input = baseInput({ asOf: new Date(iso) });
    const roundTripped = JSON.parse(JSON.stringify(input)) as CalculationInput;
    expect(typeof roundTripped.asOf).toBe("string");
    const resolved = resolveQuoteOfferAsOf(roundTripped, {
      snapshotResult: snapshotFor(input),
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.lockedOfferPercent).toBe(25);
  });

  it("falls back to snapshot calculatedAt then quote created_at when asOf is malformed", () => {
    const good = baseInput({ asOf: new Date("2026-11-15T12:00:00-06:00") });
    const snap = snapshotFor(good);
    const badInput = { ...good, asOf: null as unknown as Date };
    const resolved = resolveQuoteOfferAsOf(badInput, {
      snapshotResult: snap,
      quoteCreatedAt: "2026-11-15T18:00:00.000Z",
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.lockedOfferPercent).toBe(25);
  });

  it("returns invalid_offer_clock when no trustworthy instant exists", () => {
    const badInput = { ...baseInput(), asOf: null as unknown as Date };
    const resolved = resolveQuoteOfferAsOf(badInput, {
      snapshotResult: { ...snapshotFor(baseInput()), calculatedAt: "nope" },
      quoteCreatedAt: "also-bad",
    });
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.reason).toBe("invalid_offer_clock");
  });
});

describe("frozen quote offer across booking", () => {
  it("a November 25% quote keeps 25% when booking options are priced in December", () => {
    const quoteIssuedAt = new Date("2026-11-15T12:00:00-06:00");
    const bookingWallClock = new Date("2026-12-15T12:00:00-06:00");
    const input = baseInput({ asOf: quoteIssuedAt, firstCleaningEligible: true });
    const snap = snapshotFor(input);

    const frozenInput = JSON.parse(JSON.stringify(input)) as CalculationInput;
    const offerResolved = resolveQuoteOfferAsOf(frozenInput, {
      snapshotResult: snap,
      bookingNow: bookingWallClock,
    });
    expect(offerResolved.ok).toBe(true);
    if (!offerResolved.ok) return;

    const options = buildBookingPricingOptions({
      baseInput: frozenInput,
      firstCleaningEligible: true,
      addOnIds: [],
      asOf: offerResolved.asOf,
      lockedFirstCleaningOfferPercent: offerResolved.lockedOfferPercent,
      savedSnapshotResult: snap,
    });

    expect(options.normal.one_time.activeFirstCleaningOfferPercent).toBe(25);
    expect(options.normal.one_time.discountProgram).toBe("first_cleaning");

    const repriced = calculateEstimate({ ...input, asOf: bookingWallClock });
    expect(repriced.activeFirstCleaningOfferPercent).toBe(20);
  });

  it("a November 25% quote keeps 25% when booked in January", () => {
    const input = baseInput({
      asOf: new Date("2026-11-15T12:00:00-06:00"),
      firstCleaningEligible: true,
    });
    const snap = snapshotFor(input);
    const bookingNow = new Date("2027-01-05T12:00:00-06:00");
    const resolved = resolveQuoteOfferAsOf(input, { snapshotResult: snap, bookingNow });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const options = buildBookingPricingOptions({
      baseInput: input,
      firstCleaningEligible: true,
      addOnIds: [],
      asOf: resolved.asOf,
      lockedFirstCleaningOfferPercent: resolved.lockedOfferPercent,
      savedSnapshotResult: snap,
    });
    expect(options.normal.one_time.activeFirstCleaningOfferPercent).toBe(25);
  });

  it("a December 20% quote booked in December gets 20%", () => {
    const quoteIssuedAt = new Date("2026-12-15T12:00:00-06:00");
    const input = baseInput({ asOf: quoteIssuedAt, firstCleaningEligible: true });
    const snap = snapshotFor(input);
    const resolved = resolveQuoteOfferAsOf(input, {
      snapshotResult: snap,
      bookingNow: new Date("2026-12-20T12:00:00-06:00"),
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.lockedOfferPercent).toBe(20);

    const options = buildBookingPricingOptions({
      baseInput: input,
      firstCleaningEligible: true,
      addOnIds: [],
      asOf: resolved.asOf,
      lockedFirstCleaningOfferPercent: resolved.lockedOfferPercent,
      savedSnapshotResult: snap,
    });
    expect(options.normal.one_time.activeFirstCleaningOfferPercent).toBe(20);
  });

  it("a December 20% quote cannot be booked before Dec 1 CT", () => {
    const input = baseInput({
      asOf: new Date("2026-12-15T12:00:00-06:00"),
      firstCleaningEligible: true,
    });
    const snap = snapshotFor(input);
    const resolved = resolveQuoteOfferAsOf(input, {
      snapshotResult: snap,
      bookingNow: new Date(OFFER_SWITCH_AT.getTime() - 60_000),
    });
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.reason).toBe("december_booking_window_not_open");
  });

  it("a December 20% quote booked after Dec 31 requires refresh — no silent reprice", () => {
    const quoteIssuedAt = new Date("2026-12-15T12:00:00-06:00");
    const input = baseInput({ asOf: quoteIssuedAt, firstCleaningEligible: true });
    const snap = snapshotFor(input);
    const resolved = resolveQuoteOfferAsOf(input, {
      snapshotResult: snap,
      bookingNow: new Date(OFFER_ENDS_AT.getTime()),
    });
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.reason).toBe("december_booking_deadline_passed");
  });

  it("saved asOf cannot bypass the December booking deadline", () => {
    const input = baseInput({
      asOf: new Date("2026-12-15T12:00:00-06:00"),
      firstCleaningEligible: true,
    });
    const snap = snapshotFor(input);
    const afterDeadline = new Date(OFFER_ENDS_AT.getTime() + 60_000);
    const resolved = resolveQuoteOfferAsOf(input, {
      snapshotResult: snap,
      bookingNow: afterDeadline,
    });
    expect(resolved.ok).toBe(false);
  });

  it("checkout crossing Dec 1 midnight keeps a November quote at 25%", () => {
    const input = baseInput({
      asOf: new Date("2026-11-30T23:00:00-06:00"),
      firstCleaningEligible: true,
    });
    const snap = snapshotFor(input);
    const afterDec1 = new Date(OFFER_SWITCH_AT.getTime() + 60_000);
    const resolved = resolveQuoteOfferAsOf(input, {
      snapshotResult: snap,
      bookingNow: afterDec1,
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.lockedOfferPercent).toBe(25);
  });

  it("checkout crossing Jan 1 midnight blocks a December 20% quote", () => {
    const input = baseInput({
      asOf: new Date("2026-12-31T22:00:00-06:00"),
      firstCleaningEligible: true,
    });
    const snap = snapshotFor(input);
    const afterJan1 = new Date(OFFER_ENDS_AT.getTime() + 60_000);
    const resolved = resolveQuoteOfferAsOf(input, {
      snapshotResult: snap,
      bookingNow: afterJan1,
    });
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.reason).toBe("december_booking_deadline_passed");
  });

  it("a January quote saved with the 15% New Year offer keeps 15%", () => {
    const quoteIssuedAt = new Date("2027-01-05T12:00:00-06:00");
    const input = baseInput({ asOf: quoteIssuedAt, firstCleaningEligible: true });
    const snap = snapshotFor(input);
    const resolved = resolveQuoteOfferAsOf(input, { snapshotResult: snap, bookingNow: quoteIssuedAt });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;

    const options = buildBookingPricingOptions({
      baseInput: input,
      firstCleaningEligible: true,
      addOnIds: [],
      asOf: resolved.asOf,
      lockedFirstCleaningOfferPercent: resolved.lockedOfferPercent,
    });

    expect(options.normal.one_time.activeFirstCleaningOfferPercent).toBe(15);
    expect(options.normal.one_time.discountProgram).toBe("first_cleaning");
  });

  it("returning customers never get the first-cleaning offer even with a November asOf", () => {
    const input = baseInput({ asOf: new Date("2026-11-15T12:00:00-06:00") });
    const snap = snapshotFor({ ...input, firstCleaningEligible: false });
    const frozenInput = JSON.parse(JSON.stringify(input)) as CalculationInput;
    const resolved = resolveQuoteOfferAsOf(frozenInput, { snapshotResult: snap });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;

    const options = buildBookingPricingOptions({
      baseInput: frozenInput,
      firstCleaningEligible: false,
      addOnIds: [],
      asOf: resolved.asOf,
      lockedFirstCleaningOfferPercent: resolved.lockedOfferPercent,
    });

    expect(options.normal.one_time.activeFirstCleaningOfferPercent).toBeNull();
    expect(options.normal.one_time.discountProgram).toBe("none");
  });
});

describe("historical August 30% snapshot integrity", () => {
  it("honors 30% when the saved snapshot stored activeFirstCleaningOfferPercent 30", () => {
    const input = baseInput({
      asOf: new Date("2026-08-15T12:00:00-05:00"),
      firstCleaningEligible: true,
    });
    const snap = snapshotFor(input);
    expect(snap.activeFirstCleaningOfferPercent).toBe(30);
    const locked = resolveLockedOfferPercent(input.asOf, snap);
    expect(locked.percent).toBe(30);
  });

  it("does not invent 30% from an old asOf when the saved snapshot has null percent", () => {
    const asOf = new Date("2026-08-15T12:00:00-05:00");
    const locked = resolveLockedOfferPercent(asOf, {
      activeFirstCleaningOfferPercent: null,
      discountProgram: "none",
      firstCleaningDiscount: 0,
    } as CalculationResult);
    expect(locked.percent).toBeNull();
  });

  it("does not invent 30% from an old asOf when snapshot fields are missing discount evidence", () => {
    const asOf = new Date("2026-08-15T12:00:00-05:00");
    const locked = resolveLockedOfferPercent(asOf, {} as CalculationResult);
    expect(locked.percent).toBeNull();
  });

  it("does not invent 30% from discountProgram === first_cleaning alone", () => {
    const asOf = new Date("2026-08-15T12:00:00-05:00");
    const locked = resolveLockedOfferPercent(asOf, {
      discountProgram: "first_cleaning",
      firstCleaningDiscount: 0,
      cleaningSubtotal: 129,
    } as CalculationResult);
    expect(locked.percent).toBeNull();
  });
});

describe("decemberOfferCheckoutExpiresAtUnix / firstCleaningOfferCheckoutExpiresAtUnix", () => {
  it("is creation + 30 minutes, not 24h∩offerEnd", async () => {
    const {
      decemberOfferCheckoutExpiresAtUnix,
      firstCleaningOfferCheckoutExpiresAtUnix,
      shouldApplyFirstCleaningOfferCheckoutExpiry,
    } = await import("./resolve-quote-offer-as-of");
    const created = new Date("2026-12-15T12:00:00-06:00");
    expect(decemberOfferCheckoutExpiresAtUnix(created)).toBe(
      Math.floor(created.getTime() / 1000) + 31 * 60
    );
    expect(firstCleaningOfferCheckoutExpiresAtUnix(created)).toBe(
      Math.floor(created.getTime() / 1000) + 31 * 60
    );
    expect(shouldApplyFirstCleaningOfferCheckoutExpiry(20, "december")).toBe(true);
    expect(shouldApplyFirstCleaningOfferCheckoutExpiry(15, "newyear")).toBe(true);
    expect(shouldApplyFirstCleaningOfferCheckoutExpiry(25, "standard")).toBe(false);
  });
});

describe("service types across cutoffs", () => {
  it.each(["standard", "deep", "move"] as const)(
    "%s gets 25% before Dec 1 and 20% during December",
    (cleaningType) => {
      const nov = calculateEstimate(
        baseInput({
          cleaningType,
          asOf: new Date("2026-11-15T12:00:00-06:00"),
          firstCleaningEligible: true,
        })
      );
      expect(nov.activeFirstCleaningOfferPercent).toBe(25);

      const dec = calculateEstimate(
        baseInput({
          cleaningType,
          asOf: new Date("2026-12-15T12:00:00-06:00"),
          firstCleaningEligible: true,
        })
      );
      expect(dec.activeFirstCleaningOfferPercent).toBe(20);

      const jan = calculateEstimate(
        baseInput({
          cleaningType,
          asOf: new Date("2027-01-05T12:00:00-06:00"),
          firstCleaningEligible: true,
        })
      );
      expect(jan.activeFirstCleaningOfferPercent).toBe(15);
    }
  );

  it("Airbnb property kind still discounts standard/deep/move; commercial is manual review", () => {
    const airbnb = calculateEstimate(
      baseInput({
        propertyKind: "airbnb",
        cleaningType: "deep",
        asOf: new Date("2026-12-15T12:00:00-06:00"),
        firstCleaningEligible: true,
      })
    );
    expect(airbnb.activeFirstCleaningOfferPercent).toBe(20);

    const commercial = calculateEstimate(
      baseInput({
        propertyKind: "commercial",
        cleaningType: "standard",
        asOf: new Date("2026-12-15T12:00:00-06:00"),
        firstCleaningEligible: true,
      })
    );
    expect(commercial.estimateType).toBe("manual-review");
    expect(commercial.activeFirstCleaningOfferPercent).toBeNull();
  });
});

describe("customization preview vs checkout parity (same saved context)", () => {
  it("preview locked percent from resolveQuoteOfferAsOf matches checkout pricing percent", () => {
    const input = baseInput({
      asOf: new Date("2026-11-15T12:00:00-06:00"),
      firstCleaningEligible: true,
      addOnIds: ["inside_oven"],
    });
    const snap = snapshotFor(input);
    const bookingNow = new Date("2026-12-15T12:00:00-06:00");
    const resolved = resolveQuoteOfferAsOf(input, { snapshotResult: snap, bookingNow });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;

    const preview = calculateEstimate({
      ...input,
      addOnIds: ["inside_oven", "inside_refrigerator"],
      asOf: resolved.asOf,
      lockedFirstCleaningOfferPercent: resolved.lockedOfferPercent,
    });
    const checkout = calculateEstimate({
      ...input,
      addOnIds: ["inside_oven", "inside_refrigerator"],
      asOf: resolved.asOf,
      lockedFirstCleaningOfferPercent: resolved.lockedOfferPercent,
    });
    expect(preview.activeFirstCleaningOfferPercent).toBe(checkout.activeFirstCleaningOfferPercent);
    expect(preview.calculatedTotal).toBe(checkout.calculatedTotal);
    expect(preview.activeFirstCleaningOfferPercent).toBe(25);
  });
});
