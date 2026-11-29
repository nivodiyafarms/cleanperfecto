import {
  getActiveFirstCleaningOffer,
  OFFER_ENDS_AT,
  type FirstCleaningOfferType,
} from "@/lib/offers/first-cleaning-offer";
import type { CalculationInput, CalculationResult } from "@/lib/pricing/types";

export const OFFER_REFRESH_REQUIRED_MESSAGE =
  "This promotional offer is no longer available for booking. Please request a refreshed quote to see current pricing before payment.";

export const INVALID_OFFER_CLOCK_MESSAGE =
  "We couldn't verify this quote's original offer terms. Please request a refreshed quote.";

/** Canonical mid-phase instants used when a saved snapshot locks a percent but asOf must still drive calculateEstimate. */
const CANONICAL_AS_OF: Record<30 | 25 | 20, Date> = {
  30: new Date("2026-08-15T17:00:00.000Z"), // CDT noon-ish Aug 15
  25: new Date("2026-10-15T17:00:00.000Z"), // CDT noon-ish Oct 15
  20: new Date("2026-12-15T18:00:00.000Z"), // CST noon-ish Dec 15
};

export type ResolveQuoteOfferFailureReason = "invalid_offer_clock" | "december_booking_deadline_passed";

export type ResolveQuoteOfferResult =
  | {
      ok: true;
      /** Instant passed into calculateEstimate — chosen so the engine applies the locked saved percent. */
      asOf: Date;
      /** Trusted offer percent from the saved snapshot (or derived when snapshot percent is absent but non-launch). */
      lockedOfferPercent: number | null;
      offerType: FirstCleaningOfferType | null;
      /** Wall-clock instant used for the December booking-deadline check. */
      bookingNow: Date;
    }
  | {
      ok: false;
      reason: ResolveQuoteOfferFailureReason;
      message: string;
    };

export interface ResolveQuoteOfferOptions {
  /** Frozen CalculationResult from pricing_snapshot.result — preferred source for locked percent. */
  snapshotResult?: CalculationResult | null;
  /** quote_requests.created_at fallback when asOf / calculatedAt are unusable. */
  quoteCreatedAt?: string | null;
  /** Booking wall clock (server). Defaults to now. December 20% requires this to be before OFFER_ENDS_AT. */
  bookingNow?: Date;
}

/**
 * Accept only a real Date instance or a non-empty ISO-ish string that parses
 * to a finite instant. Rejects null, undefined, numbers (incl. 0 → 1970),
 * objects, and invalid strings. Never returns an epoch default.
 */
export function parseTrustedOfferInstant(raw: unknown): Date | null {
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) ? raw : null;
  }
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = new Date(trimmed);
  const ms = parsed.getTime();
  if (!Number.isFinite(ms)) {
    return null;
  }
  return parsed;
}

function derivePercentFromAsOf(asOf: Date): { percent: number | null; offerType: FirstCleaningOfferType | null } {
  const offer = getActiveFirstCleaningOffer(asOf);
  if (!offer) {
    return { percent: null, offerType: null };
  }
  return { percent: offer.percent, offerType: offer.offerType };
}

/**
 * Lock the offer percent from the saved snapshot when present. An old asOf
 * alone is never enough to invent August's 30% — the snapshot must show the
 * launch offer was actually applied (or explicitly store percent 30).
 */
export function resolveLockedOfferPercent(
  asOf: Date,
  snapshotResult?: CalculationResult | null
): { percent: number | null; offerType: FirstCleaningOfferType | null } {
  const derived = derivePercentFromAsOf(asOf);

  if (snapshotResult && "activeFirstCleaningOfferPercent" in snapshotResult) {
    const saved = snapshotResult.activeFirstCleaningOfferPercent;
    if (typeof saved === "number" && Number.isFinite(saved) && saved > 0) {
      const offerType: FirstCleaningOfferType | null =
        saved === 30 ? "launch" : saved === 25 ? "standard" : saved === 20 ? "december" : derived.offerType;
      return { percent: saved, offerType };
    }
    // Explicit null on the saved result — do not invent a percent from asOf,
    // especially not a 30% launch offer from an old timestamp alone.
    if (saved === null) {
      return { percent: null, offerType: null };
    }
  }

  // Snapshot missing the field entirely (malformed / unexpected): never
  // invent launch 30% from asOf alone. Allow 25%/20%/none derivation only
  // when the snapshot also lacks contradictory discount evidence.
  if (derived.offerType === "launch") {
    const applied =
      snapshotResult?.discountProgram === "first_cleaning" ||
      (typeof snapshotResult?.firstCleaningDiscount === "number" && snapshotResult.firstCleaningDiscount > 0);
    if (!applied) {
      return { percent: null, offerType: null };
    }
  }

  return derived;
}

function asOfForLockedPercent(percent: number | null, fallbackAsOf: Date): Date {
  if (percent === 30) return CANONICAL_AS_OF[30];
  if (percent === 25) return CANONICAL_AS_OF[25];
  if (percent === 20) return CANONICAL_AS_OF[20];
  if (percent === null) {
    // Force the engine into the post-offer window so a locked "no offer"
    // cannot be resurrected by a stale asOf inside an active window.
    return new Date(Math.max(fallbackAsOf.getTime(), OFFER_ENDS_AT.getTime()));
  }
  return fallbackAsOf;
}

/**
 * Resolve the offer clock and locked percent for booking / preview.
 *
 * - November (standard 25%) and launch (30%, only when the snapshot supports
 *   it) quotes keep their terms when booked later.
 * - December 20% requires the booking wall clock to be before OFFER_ENDS_AT
 *   (Jan 1, 2027 00:00 CT). Saved asOf alone cannot bypass that deadline.
 * - Malformed asOf falls back to snapshot calculatedAt, then quote created_at.
 */
export function resolveQuoteOfferAsOf(
  baseInput: CalculationInput,
  options: ResolveQuoteOfferOptions = {}
): ResolveQuoteOfferResult {
  const bookingNow = options.bookingNow ?? new Date();

  const fromInput = parseTrustedOfferInstant(baseInput.asOf as unknown);
  const fromCalculatedAt = parseTrustedOfferInstant(options.snapshotResult?.calculatedAt);
  const fromCreatedAt = parseTrustedOfferInstant(options.quoteCreatedAt);

  const trustedInstant = fromInput ?? fromCalculatedAt ?? fromCreatedAt;
  if (!trustedInstant) {
    return { ok: false, reason: "invalid_offer_clock", message: INVALID_OFFER_CLOCK_MESSAGE };
  }

  const locked = resolveLockedOfferPercent(trustedInstant, options.snapshotResult);

  // December promotional quotes: booking must complete during December 2026 CT.
  if (locked.percent === 20 || locked.offerType === "december") {
    if (bookingNow.getTime() >= OFFER_ENDS_AT.getTime()) {
      return {
        ok: false,
        reason: "december_booking_deadline_passed",
        message: OFFER_REFRESH_REQUIRED_MESSAGE,
      };
    }
  }

  return {
    ok: true,
    asOf: asOfForLockedPercent(locked.percent, trustedInstant),
    lockedOfferPercent: locked.percent,
    offerType: locked.offerType,
    bookingNow,
  };
}

/**
 * Back-compat helper used by call sites that previously expected a bare Date
 * and threw on invalid input. Prefer resolveQuoteOfferAsOf for new code.
 */
export function requireQuoteOfferAsOf(baseInput: CalculationInput, options: ResolveQuoteOfferOptions = {}): Date {
  const resolved = resolveQuoteOfferAsOf(baseInput, options);
  if (!resolved.ok) {
    throw new Error(resolved.message);
  }
  return resolved.asOf;
}

/**
 * Stripe Checkout `expires_at` for a December 20% booking: the earlier of
 * Stripe's default ~24h window and OFFER_ENDS_AT, so a session opened on
 * Dec 31 cannot settle the expired offer after Jan 1 CT.
 */
export function decemberOfferCheckoutExpiresAtUnix(bookingNow: Date = new Date()): number | null {
  if (bookingNow.getTime() >= OFFER_ENDS_AT.getTime()) {
    return null;
  }
  const twentyFourHours = Math.floor(bookingNow.getTime() / 1000) + 24 * 60 * 60;
  const offerEndUnix = Math.floor(OFFER_ENDS_AT.getTime() / 1000);
  // Stripe requires expires_at at least 30 minutes in the future.
  const minExpiry = Math.floor(bookingNow.getTime() / 1000) + 30 * 60;
  const expires = Math.min(twentyFourHours, offerEndUnix);
  return expires >= minExpiry ? expires : minExpiry;
}
