import { describe, expect, it } from "vitest";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import { BASE_PRICES } from "@/lib/pricing/config";
import { resolveCustomerBookingPrice } from "@/lib/pricing/customer-booking-price";
import type { CalculationInput, CalculationResult } from "@/lib/pricing/types";
import { OFFER_ENDS_AT, OFFER_SWITCH_AT } from "@/lib/offers/first-cleaning-offer";
import {
  isPricingSnapshotSufficient,
  isUnchangedNormalBookingSelection,
  OUTDOOR_EXTRAS_NOT_AVAILABLE_ON_PREPAID_MESSAGE,
  resolveNormalBookingCheckoutPricing,
  resolvePrepaidBookingCheckoutPricing,
} from "./resolve-booking-checkout-pricing";
import {
  decemberOfferCheckoutExpiresAtUnix,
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

function snapshotFor(input: CalculationInput, overrides?: Parameters<typeof calculateEstimate>[1]): CalculationResult {
  return calculateEstimate(input, overrides);
}

describe("Gap 1 — unchanged quotes keep saved dollars", () => {
  it("retains original saved pricing when catalog base prices change", () => {
    const input = baseInput({
      asOf: new Date("2026-11-15T12:00:00-06:00"),
      firstCleaningEligible: true,
    });
    const saved = snapshotFor(input);
    const originalPrice = resolveCustomerBookingPrice(saved);

    const inflatedPrices = {
      ...BASE_PRICES,
      standard: {
        ...BASE_PRICES.standard,
        "1br_1ba": BASE_PRICES.standard["1br_1ba"] + 200,
      },
    };
    const liveRecalc = snapshotFor(input, { basePrices: inflatedPrices });
    expect(resolveCustomerBookingPrice(liveRecalc)).toBeGreaterThan(originalPrice);

    const pricing = resolveNormalBookingCheckoutPricing({
      baseInput: input,
      snapshotResult: saved,
      firstCleaningEligible: true,
      bookingNow: new Date("2026-11-20T12:00:00-06:00"),
      selection: {
        frequency: "one_time",
        addOnIds: [],
      },
    });

    expect(pricing.ok).toBe(true);
    if (!pricing.ok) return;
    expect(pricing.source).toBe("saved_snapshot");
    expect(pricing.customerBookingPrice).toBe(originalPrice);
    expect(pricing.result).toBe(saved);
  });

  it("does not reprice a saved sofa snapshot amount when selection is unchanged", () => {
    const input = baseInput({
      quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 3 }],
      firstCleaningEligible: true,
    });
    // Historical snapshot dollars (pre-$19 flat) — must be preserved when unchanged.
    const saved = {
      ...snapshotFor(input),
      quantifiedAddOns: [
        { id: "sofa_cleaning" as const, label: "Sofa / Couch Cleaning", quantity: 3, amount: 39 },
      ],
      quantifiedAddOnsTotal: 39,
      calculatedTotal: 200,
      preDiscountTotal: 250,
    };
    const pricing = resolveNormalBookingCheckoutPricing({
      baseInput: input,
      snapshotResult: saved,
      firstCleaningEligible: true,
      selection: {
        frequency: "one_time",
        addOnIds: [],
        quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 3 }],
      },
    });
    expect(pricing.ok).toBe(true);
    if (!pricing.ok) return;
    expect(pricing.source).toBe("saved_snapshot");
    expect(pricing.result.quantifiedAddOnsTotal).toBe(39);
    expect(pricing.result.quantifiedAddOns[0]?.amount).toBe(39);
    expect(pricing.customerBookingPrice).toBe(resolveCustomerBookingPrice(saved));
  });

  it("requires revised-estimate acceptance when scope is customized", () => {
    const input = baseInput({ firstCleaningEligible: true });
    const saved = snapshotFor(input);

    const blocked = resolveNormalBookingCheckoutPricing({
      baseInput: input,
      snapshotResult: saved,
      firstCleaningEligible: true,
      selection: {
        frequency: "one_time",
        addOnIds: ["inside_oven"],
        revisedEstimateAccepted: false,
      },
    });
    expect(blocked.ok).toBe(false);
    if (blocked.ok) return;
    expect(blocked.reason).toBe("revised_estimate_acceptance_required");

    const accepted = resolveNormalBookingCheckoutPricing({
      baseInput: input,
      snapshotResult: saved,
      firstCleaningEligible: true,
      selection: {
        frequency: "one_time",
        addOnIds: ["inside_oven"],
        revisedEstimateAccepted: true,
      },
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.source).toBe("revised_estimate");
    expect(accepted.customerBookingPrice).not.toBe(resolveCustomerBookingPrice(saved));
  });

  it("does not silently keep the offer price when eligibility is lost", () => {
    const input = baseInput({ firstCleaningEligible: true });
    const saved = snapshotFor(input);
    expect(saved.discountProgram).toBe("first_cleaning");

    const blocked = resolveNormalBookingCheckoutPricing({
      baseInput: input,
      snapshotResult: saved,
      firstCleaningEligible: false,
      selection: { frequency: "one_time", addOnIds: [] },
    });
    expect(blocked.ok).toBe(false);
    if (blocked.ok) return;
    expect(blocked.reason).toBe("revised_estimate_acceptance_required");

    const accepted = resolveNormalBookingCheckoutPricing({
      baseInput: input,
      snapshotResult: saved,
      firstCleaningEligible: false,
      selection: { frequency: "one_time", addOnIds: [], revisedEstimateAccepted: true },
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.source).toBe("revised_estimate");
    expect(accepted.result.activeFirstCleaningOfferPercent).toBeNull();
    expect(accepted.customerBookingPrice).not.toBe(resolveCustomerBookingPrice(saved));
  });

  it("does not invent an offer price for an ineligible customized quote", () => {
    const input = baseInput({ firstCleaningEligible: false });
    const saved = snapshotFor(input);
    expect(saved.activeFirstCleaningOfferPercent).toBeNull();

    const accepted = resolveNormalBookingCheckoutPricing({
      baseInput: input,
      snapshotResult: saved,
      firstCleaningEligible: false,
      selection: {
        frequency: "weekly",
        addOnIds: [],
        revisedEstimateAccepted: true,
      },
      bookingNow: new Date("2026-12-15T12:00:00-06:00"),
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.result.activeFirstCleaningOfferPercent).toBeNull();
  });
});

describe("Gap 2 — December expires_at is creation + 31 minutes (technical TTL)", () => {
  it("sets expires_at to creation+31min before cutoff", () => {
    const created = new Date("2026-12-31T23:50:00-06:00");
    const expires = decemberOfferCheckoutExpiresAtUnix(created);
    expect(expires).toBe(Math.floor(created.getTime() / 1000) + 31 * 60);
  });

  it("returns null after cutoff — no new promo session", () => {
    expect(decemberOfferCheckoutExpiresAtUnix(new Date(OFFER_ENDS_AT.getTime()))).toBeNull();
    expect(decemberOfferCheckoutExpiresAtUnix(new Date(OFFER_ENDS_AT.getTime() + 60_000))).toBeNull();
  });

  it("prepaid revised path still requires acceptance and honors December gates", () => {
    const input = baseInput({
      asOf: new Date("2026-12-15T12:00:00-06:00"),
      firstCleaningEligible: true,
    });
    const saved = snapshotFor(input);

    const blocked = resolvePrepaidBookingCheckoutPricing({
      baseInput: input,
      snapshotResult: saved,
      frequency: "weekly",
      firstCleaningEligible: true,
      bookingNow: new Date("2026-12-20T12:00:00-06:00"),
    });
    expect(blocked.ok).toBe(false);
    if (blocked.ok) return;
    expect(blocked.reason).toBe("revised_estimate_acceptance_required");

    const afterCutoff = resolvePrepaidBookingCheckoutPricing({
      baseInput: input,
      snapshotResult: saved,
      frequency: "weekly",
      firstCleaningEligible: true,
      revisedEstimateAccepted: true,
      bookingNow: new Date(OFFER_ENDS_AT.getTime() + 60_000),
    });
    expect(afterCutoff.ok).toBe(false);
  });

  it("blocks prepaid checkout when porch/patio/garage outdoor extras are on the quote (Fix 2)", () => {
    const outdoorCases = [
      { porchSqFt: 80 },
      { patioSqFt: 150 },
      { garageCars: 2 },
      { trio: "small" as const },
    ];
    for (const outdoorSelection of outdoorCases) {
      const input = baseInput({
        outdoorSelection,
        quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 3 }],
        firstCleaningEligible: true,
      });
      const saved = snapshotFor(input);
      const blocked = resolvePrepaidBookingCheckoutPricing({
        baseInput: input,
        snapshotResult: saved,
        frequency: "weekly",
        firstCleaningEligible: true,
        revisedEstimateAccepted: true,
        bookingNow: new Date("2026-11-20T12:00:00-06:00"),
      });
      expect(blocked.ok).toBe(false);
      if (blocked.ok) return;
      expect(blocked.reason).toBe("outdoor_extras_not_available_on_prepaid");
      expect(blocked.message).toBe(OUTDOOR_EXTRAS_NOT_AVAILABLE_ON_PREPAID_MESSAGE);
    }
  });

  it("still allows prepaid checkout with sofa/windows and no outdoor extras", () => {
    const input = baseInput({
      quantifiedAddOns: [
        { id: "sofa_cleaning", quantity: 3 },
        { id: "interior_window_detailing", quantity: 5 },
        { id: "exterior_window_cleaning", quantity: 5 },
      ],
      firstCleaningEligible: true,
    });
    const saved = snapshotFor(input);
    const pricing = resolvePrepaidBookingCheckoutPricing({
      baseInput: input,
      snapshotResult: saved,
      frequency: "weekly",
      firstCleaningEligible: true,
      revisedEstimateAccepted: true,
      bookingNow: new Date("2026-11-20T12:00:00-06:00"),
    });
    expect(pricing.ok).toBe(true);
    if (!pricing.ok) return;
    expect(pricing.result.quantifiedAddOnsTotal).toBe(157);
    expect(pricing.result.outdoorChargesTotal).toBe(0);
  });
});

describe("Gap 3 — both December boundaries via server time", () => {
  it("blocks booking a 20% quote before Dec 1 CT", () => {
    const input = baseInput({
      asOf: new Date("2026-12-15T12:00:00-06:00"),
      firstCleaningEligible: true,
    });
    const saved = snapshotFor(input);
    expect(saved.activeFirstCleaningOfferPercent).toBe(20);

    const beforeDec1 = resolveQuoteOfferAsOf(input, {
      snapshotResult: saved,
      bookingNow: new Date(OFFER_SWITCH_AT.getTime() - 60_000),
    });
    expect(beforeDec1.ok).toBe(false);
    if (beforeDec1.ok) return;
    expect(beforeDec1.reason).toBe("december_booking_window_not_open");
  });

  it("allows December 20% during the window and keeps November 25% after Dec 1", () => {
    const decInput = baseInput({
      asOf: new Date("2026-12-15T12:00:00-06:00"),
      firstCleaningEligible: true,
    });
    const decSnap = snapshotFor(decInput);
    const during = resolveQuoteOfferAsOf(decInput, {
      snapshotResult: decSnap,
      bookingNow: new Date("2026-12-20T12:00:00-06:00"),
    });
    expect(during.ok).toBe(true);
    if (!during.ok) return;
    expect(during.lockedOfferPercent).toBe(20);

    const novInput = baseInput({
      asOf: new Date("2026-11-15T12:00:00-06:00"),
      firstCleaningEligible: true,
    });
    const novSnap = snapshotFor(novInput);
    const afterDec1 = resolveQuoteOfferAsOf(novInput, {
      snapshotResult: novSnap,
      bookingNow: new Date(OFFER_SWITCH_AT.getTime() + 60_000),
    });
    expect(afterDec1.ok).toBe(true);
    if (!afterDec1.ok) return;
    expect(afterDec1.lockedOfferPercent).toBe(25);
  });
});

describe("Gap 4 — out-of-range dates never grant launch 30%", () => {
  it("rejects epoch / 1970 and requires refresh when no in-range fallback exists", () => {
    expect(parseTrustedOfferInstant("1970-01-01T00:00:00.000Z")?.toISOString()).toBe(
      "1970-01-01T00:00:00.000Z"
    );

    const badInput = baseInput({
      asOf: new Date("1970-01-01T00:00:00.000Z"),
      firstCleaningEligible: true,
    });
    const resolved = resolveQuoteOfferAsOf(badInput, {
      snapshotResult: {
        ...snapshotFor(baseInput()),
        calculatedAt: "1970-01-01T00:00:00.000Z",
        activeFirstCleaningOfferPercent: null,
        discountProgram: "none",
        firstCleaningDiscount: 0,
      },
      quoteCreatedAt: "1970-01-01T00:00:00.000Z",
      bookingNow: new Date("2026-11-15T12:00:00-06:00"),
    });
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.reason).toBe("invalid_offer_clock");
  });

  it("falls back to a valid calculatedAt when asOf is 1970", () => {
    const good = baseInput({ asOf: new Date("2026-11-15T12:00:00-06:00") });
    const snap = snapshotFor(good);
    const badInput = { ...good, asOf: new Date("1970-01-01T00:00:00.000Z") };
    const resolved = resolveQuoteOfferAsOf(badInput, {
      snapshotResult: snap,
      bookingNow: new Date("2026-11-20T12:00:00-06:00"),
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.lockedOfferPercent).toBe(25);
  });
});

describe("August 30% requires explicit percent or sufficient amounts", () => {
  it("honors explicit saved percent 30", () => {
    const asOf = new Date("2026-08-15T12:00:00-05:00");
    const locked = resolveLockedOfferPercent(asOf, {
      activeFirstCleaningOfferPercent: 30,
      discountProgram: "first_cleaning",
      firstCleaningDiscount: 38.7,
      cleaningSubtotal: 129,
    } as CalculationResult);
    expect(locked.percent).toBe(30);
  });

  it("does not grant 30% from discountProgram === first_cleaning alone", () => {
    const asOf = new Date("2026-08-15T12:00:00-05:00");
    const locked = resolveLockedOfferPercent(asOf, {
      discountProgram: "first_cleaning",
      firstCleaningDiscount: 0,
      cleaningSubtotal: 129,
    } as CalculationResult);
    expect(locked.percent).toBeNull();
  });

  it("infers 30% from sufficient saved dollar amounts", () => {
    const asOf = new Date("2026-08-15T12:00:00-05:00");
    const locked = resolveLockedOfferPercent(asOf, {
      discountProgram: "first_cleaning",
      firstCleaningDiscount: 38.7,
      cleaningSubtotal: 129,
    } as CalculationResult);
    expect(locked.percent).toBe(30);
  });
});

describe("snapshot sufficiency helpers", () => {
  it("marks a complete instant-range snapshot sufficient", () => {
    const saved = snapshotFor(baseInput({ firstCleaningEligible: true }));
    expect(isPricingSnapshotSufficient(saved)).toBe(true);
  });

  it("detects unchanged vs customized selection", () => {
    const input = baseInput();
    const saved = snapshotFor(input);
    expect(
      isUnchangedNormalBookingSelection(input, saved, { frequency: "one_time", addOnIds: [] }, true)
    ).toBe(true);
    expect(
      isUnchangedNormalBookingSelection(
        input,
        saved,
        { frequency: "one_time", addOnIds: ["inside_oven"] },
        true
      )
    ).toBe(false);
  });
});
