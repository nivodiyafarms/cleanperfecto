import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import FirstCleaningOfferBadge from "@/components/hero/FirstCleaningOfferBadge";
import HeroOfferBadge from "@/components/hero/HeroOfferBadge";
import RewardsOngoingOffer from "@/components/offers/RewardsOngoingOffer";
import type Stripe from "stripe";
import { getOrCreateCheckoutSessionUrl } from "@/lib/booking/create-checkout-attempt";
import { createFakeBookingRepository } from "@/lib/booking/test-support/fake-booking-repository";
import type { NewBookingOrderRow } from "@/lib/booking/types";
import { resolveNormalBookingCheckoutPricing } from "@/lib/booking/resolve-booking-checkout-pricing";
import {
  checkoutOfferRefusalMessage,
  decemberOfferCheckoutExpiresAtUnix,
  firstCleaningOfferCheckoutExpiresAtUnix,
  resolveLockedOfferPercent,
  resolveQuoteOfferAsOf,
  shouldApplyFirstCleaningOfferCheckoutExpiry,
} from "@/lib/booking/resolve-quote-offer-as-of";
import {
  NEW_YEAR_OFFER_ENDS_AT,
  NEW_YEAR_OFFER_STARTS_AT,
  OFFER_ENDS_AT,
  getActiveFirstCleaningOffer,
} from "@/lib/offers/first-cleaning-offer";
import { getActiveOfferContent } from "@/lib/offers/offer-popup";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import type { CalculationInput, CalculationResult } from "@/lib/pricing/types";

const BEFORE_MIDNIGHT = new Date("2027-01-01T05:59:59.999Z"); // Dec 31, 2026 11:59:59.999 PM CT
const MIDNIGHT = new Date("2027-01-01T06:00:00.000Z"); // Jan 1, 2027 12:00:00 AM CT
const AFTER_MIDNIGHT = new Date("2027-01-01T06:00:00.001Z");
const FEBRUARY = new Date("2027-02-15T12:00:00-06:00");
const DECEMBER = new Date("2026-12-15T12:00:00-06:00");

function baseInput(overrides: Partial<CalculationInput> = {}): CalculationInput {
  return {
    propertyKind: "home",
    cleaningType: "standard",
    condition: "moderate",
    sizeTier: "2br_2ba",
    rooms: { bedrooms: 2, fullBathrooms: 2, halfBathrooms: 0 },
    zip: "75056",
    frequency: "one_time",
    isPrepaidPackage: false,
    visitCount: 1,
    addOnIds: [],
    firstCleaningEligible: true,
    asOf: FEBRUARY,
    ...overrides,
  };
}

function snapshotFor(input: CalculationInput): CalculationResult {
  return calculateEstimate(input);
}

describe("New Year 15% offer schedule", () => {
  it("starts exactly at Jan 1, 2027 00:00 CT, the same instant December ends", () => {
    expect(NEW_YEAR_OFFER_STARTS_AT.toISOString()).toBe("2027-01-01T06:00:00.000Z");
    expect(NEW_YEAR_OFFER_STARTS_AT.getTime()).toBe(OFFER_ENDS_AT.getTime());
    expect(NEW_YEAR_OFFER_ENDS_AT).toBeNull();
  });

  it("keeps December 20% before and at the last millisecond of Dec 31 CT", () => {
    expect(getActiveFirstCleaningOffer(DECEMBER)!.offerType).toBe("december");
    const last = getActiveFirstCleaningOffer(BEFORE_MIDNIGHT);
    expect(last!.percent).toBe(20);
    expect(last!.offerType).toBe("december");
    expect(last!.showCountdown).toBe(true);
    expect(last!.expiresAt).toBe(OFFER_ENDS_AT.toISOString());
  });

  it("switches to 15% at midnight CT and stays 15% later in February", () => {
    for (const now of [MIDNIGHT, AFTER_MIDNIGHT, FEBRUARY, new Date("2027-11-30T12:00:00-06:00")]) {
      const offer = getActiveFirstCleaningOffer(now);
      expect(offer!.percent).toBe(15);
      expect(offer!.offerType).toBe("newyear");
      expect(offer!.expiresAt).toBeNull();
      expect(offer!.showCountdown).toBe(false);
      expect(offer!.eligibleServices).toBe("all");
    }
  });

  it("can be turned off later by setting an effective end timestamp", () => {
    const end = new Date("2027-03-01T06:00:00.000Z"); // Mar 1, 2027 12:00 AM CST
    expect(getActiveFirstCleaningOffer(new Date(end.getTime() - 1), { newYearEndsAt: end })!.percent).toBe(15);
    expect(getActiveFirstCleaningOffer(end, { newYearEndsAt: end })).toBeNull();
    expect(getActiveFirstCleaningOffer(FEBRUARY, { newYearEndsAt: end })!.percent).toBe(15);
    // Setting the end never changes December.
    expect(getActiveFirstCleaningOffer(DECEMBER, { newYearEndsAt: end })!.percent).toBe(20);
  });
});

describe("New Year 15% pricing", () => {
  it("applies 15% to eligible cleaning charges for new customers", () => {
    const result = snapshotFor(baseInput({ asOf: FEBRUARY }));
    expect(result.activeFirstCleaningOfferPercent).toBe(15);
    expect(result.discountProgram).toBe("first_cleaning");
    expect(result.firstCleaningDiscount).toBeCloseTo(result.cleaningSubtotal * 0.15, 2);
  });

  it("does not apply to returning customers", () => {
    const result = snapshotFor(baseInput({ firstCleaningEligible: false }));
    expect(result.activeFirstCleaningOfferPercent).toBeNull();
    expect(result.firstCleaningDiscount).toBe(0);
  });

  it("applies to Standard, Deep, and Move-In/Move-Out", () => {
    for (const cleaningType of ["standard", "deep", "move"] as const) {
      expect(snapshotFor(baseInput({ cleaningType })).activeFirstCleaningOfferPercent).toBe(15);
    }
  });

  it("does not discount add-ons", () => {
    const without = snapshotFor(baseInput());
    const withAddOn = snapshotFor(baseInput({ addOnIds: ["inside_oven"] }));
    expect(withAddOn.pricedAddOnsTotal).toBeGreaterThan(0);
    expect(withAddOn.firstCleaningDiscount).toBeCloseTo(without.firstCleaningDiscount, 2);
  });

  it("respects the $99 minimum service total", () => {
    const small = snapshotFor(
      baseInput({ sizeTier: "1br_1ba", rooms: { bedrooms: 1, fullBathrooms: 1, halfBathrooms: 0 }, condition: "light" })
    );
    expect(small.calculatedTotal).toBeGreaterThanOrEqual(99);
    if (small.minimumServiceTotalApplied) {
      expect(small.firstCleaningDiscount).toBeLessThan(small.cleaningSubtotal * 0.15);
    }
  });

  it("does not stack with prepaid packages, and weekly recurring (21%) wins over 15%", () => {
    const prepaid = snapshotFor(
      baseInput({ frequency: "weekly", isPrepaidPackage: true, visitCount: 6 })
    );
    expect(prepaid.discountProgram).toBe("prepaid_package");
    expect(prepaid.firstCleaningDiscount).toBe(0);

    const weekly = snapshotFor(baseInput({ frequency: "weekly" }));
    expect(weekly.discountProgram).toBe("recurring_cycle");
    expect(weekly.firstCleaningDiscount).toBe(0);

    const biweekly = snapshotFor(baseInput({ frequency: "biweekly" }));
    expect(biweekly.discountProgram).toBe("first_cleaning");
    expect(biweekly.recurringAdjustment).toBe(0);
  });
});

describe("New Year 15% saved quotes and booking", () => {
  it("honors a saved 15% quote while the offer is active", () => {
    const input = baseInput({ asOf: FEBRUARY });
    const snap = snapshotFor(input);
    expect(snap.activeFirstCleaningOfferPercent).toBe(15);
    const resolved = resolveQuoteOfferAsOf(input, { snapshotResult: snap, bookingNow: new Date("2027-06-01T12:00:00-05:00") });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.lockedOfferPercent).toBe(15);
    expect(resolved.offerType).toBe("newyear");
  });

  it("requires a refreshed quote for a saved 15% quote after the offer is turned off", () => {
    const input = baseInput({ asOf: FEBRUARY });
    const snap = snapshotFor(input);
    const end = new Date("2027-03-01T06:00:00.000Z");
    const resolved = resolveQuoteOfferAsOf(input, {
      snapshotResult: snap,
      bookingNow: new Date("2027-03-02T12:00:00-06:00"),
      newYearEndsAt: end,
    });
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.reason).toBe("newyear_offer_not_active");

    const checkout = resolveNormalBookingCheckoutPricing({
      baseInput: input,
      snapshotResult: snap,
      firstCleaningEligible: true,
      selection: { frequency: "one_time", addOnIds: [] },
      bookingNow: end,
    });
    // With the real config (no end), checkout still honors 15%.
    expect(checkout.ok).toBe(true);
  });

  it("still refuses December 20% quotes after Jan 1 and never swaps in 15%", () => {
    const input = baseInput({ asOf: DECEMBER });
    const snap = snapshotFor(input);
    expect(snap.activeFirstCleaningOfferPercent).toBe(20);
    for (const bookingNow of [MIDNIGHT, FEBRUARY]) {
      const resolved = resolveQuoteOfferAsOf(input, { snapshotResult: snap, bookingNow });
      expect(resolved.ok).toBe(false);
      if (resolved.ok) return;
      expect(resolved.reason).toBe("december_booking_deadline_passed");
    }
    const checkout = resolveNormalBookingCheckoutPricing({
      baseInput: input,
      snapshotResult: snap,
      firstCleaningEligible: true,
      selection: { frequency: "one_time", addOnIds: [] },
      bookingNow: FEBRUARY,
    });
    expect(checkout.ok).toBe(false);
  });

  async function checkoutHarness(quotedAt: Date) {
    const input = baseInput({ asOf: quotedAt });
    const snap = snapshotFor(input);
    const resolved = resolveQuoteOfferAsOf(input, { snapshotResult: snap, bookingNow: quotedAt });
    if (!resolved.ok) throw new Error("expected an active offer");
    const { repo } = createFakeBookingRepository();
    const order = await repo.insertBookingOrder({ quoteRequestId: "q1", clientRequestId: "r1" } as NewBookingOrderRow);
    const created: Stripe.Checkout.SessionCreateParams[] = [];
    let session: Record<string, unknown> = {};
    const stripe = {
      checkout: {
        sessions: {
          create: async (params: Stripe.Checkout.SessionCreateParams) => {
            created.push(params);
            session = { ...params, id: "cs_1", url: "https://checkout.stripe.test/cs_1", status: "open", created: Math.floor(Date.now() / 1000) };
            return session;
          },
          retrieve: async () => session,
        },
      },
    } as unknown as Stripe;
    const promo = shouldApplyFirstCleaningOfferCheckoutExpiry(resolved.lockedOfferPercent, resolved.offerType);
    const open = () =>
      getOrCreateCheckoutSessionUrl({
        repo, stripe, bookingOrderId: order.id, mode: "setup", stripeCustomerId: "cus_1", amount: null,
        successUrl: "https://x.test/ok", cancelUrl: "https://x.test/cancel", requirePromoCheckoutTtl: promo,
        resolveExpiresAtUnix: (now) => (promo ? firstCleaningOfferCheckoutExpiresAtUnix(now) : null),
        assertStillBookable: (now) => {
          const refusal = checkoutOfferRefusalMessage(input, { snapshotResult: snap, bookingNow: now });
          if (refusal) throw new Error(refusal);
        },
      });
    return { open, created };
  }

  it("reuses an open December session after the cutoff without re-running the gate", async () => {
    const created = new Date("2026-12-31T23:50:00-06:00");
    expect(decemberOfferCheckoutExpiresAtUnix(created)).toBe(Math.floor(created.getTime() / 1000) + 1860);
    expect(decemberOfferCheckoutExpiresAtUnix(MIDNIGHT)).toBeNull();
    vi.useFakeTimers({ toFake: ["Date"], now: created });
    try {
      const harness = await checkoutHarness(DECEMBER);
      const url = await harness.open();
      vi.setSystemTime(MIDNIGHT);
      expect(await harness.open()).toBe(url);
      expect(harness.created).toHaveLength(1);
      await expect((await checkoutHarness(DECEMBER)).open()).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it("preserves explicit no-offer snapshots in January", () => {
    const input = baseInput({ asOf: FEBRUARY, firstCleaningEligible: false });
    const snap = snapshotFor(input);
    expect(snap.activeFirstCleaningOfferPercent).toBeNull();
    const resolved = resolveQuoteOfferAsOf(input, { snapshotResult: snap, bookingNow: FEBRUARY });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.lockedOfferPercent).toBeNull();
  });

  it("does not upgrade a January snapshot that lacks a percent and discount evidence", () => {
    const legacy = { ...snapshotFor(baseInput({ firstCleaningEligible: false })) } as CalculationResult & Record<string, unknown>;
    delete (legacy as Record<string, unknown>).activeFirstCleaningOfferPercent;
    const locked = resolveLockedOfferPercent(FEBRUARY, legacy);
    expect(locked.percent).toBeNull();
  });

  it("recognizes 15% from saved dollar amounts when the percent field is missing", () => {
    const snap = snapshotFor(baseInput({ asOf: FEBRUARY }));
    const legacy = { ...snap } as Record<string, unknown>;
    delete legacy.activeFirstCleaningOfferPercent;
    const locked = resolveLockedOfferPercent(FEBRUARY, legacy as unknown as CalculationResult);
    expect(locked.percent).toBe(15);
    expect(locked.offerType).toBe("newyear");
  });

  it("keeps historical 30/25/20 mapping", () => {
    const nov = baseInput({ asOf: new Date("2026-11-15T12:00:00-06:00") });
    const resolved = resolveQuoteOfferAsOf(nov, { snapshotResult: snapshotFor(nov), bookingNow: FEBRUARY });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.lockedOfferPercent).toBe(25);
  });

  it.each([["December 20%", DECEMBER], ["New Year 15%", FEBRUARY]])("gives a %s checkout the 31-minute expiry", async (_label, when) => {
    vi.useFakeTimers({ toFake: ["Date"], now: when });
    try {
      const harness = await checkoutHarness(when);
      await harness.open();
      expect(harness.created[0].expires_at).toBe(Math.floor(when.getTime() / 1000) + 1860);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("New Year 15% display with no end date", () => {
  it("popup and rewards content use New Year wording and no end date", () => {
    const content = getActiveOfferContent(FEBRUARY);
    expect(content!.headline).toBe("New Year offer: save up to 15% on your first cleaning.");
    expect(content!.endsLabel).toBe("Limited-time offer");
    expect(content!.endsLabel).not.toMatch(/Ends|Invalid/);
    expect(content!.qualification).toContain("$99 minimum service total");
    const rewards = renderToStaticMarkup(createElement(RewardsOngoingOffer, { nowIso: FEBRUARY.toISOString() }));
    expect(rewards).toContain("New Year offer: save up to 15% on your first cleaning.");
    expect(rewards).not.toContain("Ends ");
    expect(rewards).not.toContain("Invalid");
  });

  it("hero keeps December end date and countdown, then shows 15% without them", () => {
    const dec = renderToStaticMarkup(createElement(HeroOfferBadge, { nowIso: BEFORE_MIDNIGHT.toISOString() }));
    expect(dec).toContain("up to 20%");
    expect(dec).toContain("Ends Dec 31, 11:59 PM CT");
    expect(dec).toContain("hero-offer-countdown");
    const jan = renderToStaticMarkup(createElement(HeroOfferBadge, { nowIso: FEBRUARY.toISOString() }));
    expect(jan).toContain("up to 15%");
    expect(jan).toContain("Limited-time offer");
    expect(jan).not.toContain("Ends ");
    expect(jan).not.toContain("remaining");
    expect(jan).not.toContain("Invalid");
  });

  it("quote badge shows New Year wording without December text", () => {
    const html = renderToStaticMarkup(createElement(FirstCleaningOfferBadge, { nowIso: FEBRUARY.toISOString() }));
    expect(html).toContain("New Year offer: save up to 15% on your first cleaning.");
    expect(html).not.toContain("Christmas");
    expect(html).not.toContain("Dec 31");
  });

  it("quote result and quote emails only add the December deadline for 20%", () => {
    expect(readFileSync("src/components/quote-wizard/EstimateResult.tsx", "utf8")).toContain(
      "firstCleaningOfferPercent === 20"
    );
    const email = readFileSync("src/lib/instant-quote/email/build-customer-email.ts", "utf8");
    expect(email.match(/firstCleaningOfferPercent === 20/g)?.length).toBe(2);
  });

  it("terms describe the New Year offer and keep December as history", () => {
    const terms = readFileSync("src/app/terms/page.tsx", "utf8");
    expect(terms).toContain("Starting January 1, 2027: New Year offer — up to 15% off");
    expect(terms).toContain("December 1, 2026 through December 31, 2026: up to 20% off");
    expect(terms).not.toContain("Starting January 1, 2027: no first-cleaning offer");
  });
});

describe("shared-link metadata", () => {
  it.each(["src/app/page.tsx", "src/app/locations/page.tsx"])("%s sets og image, site name, type and locale", (file) => {
    const source = readFileSync(file, "utf8");
    const og = source.slice(source.indexOf("openGraph: {"), source.indexOf("},\n};"));
    expect(og).toContain('type: "website"');
    expect(og).toContain('siteName: "CleanPerfecto"');
    expect(og).toContain('locale: "en_US"');
    expect(og).toContain('url: "/images/cleanperfecto-hero-poster.webp"');
    expect(source).toContain("canonical: canonicalUrl(");
  });
});
