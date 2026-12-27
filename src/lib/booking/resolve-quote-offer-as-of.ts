import {
  getActiveFirstCleaningOffer,
  isNewYearFirstCleaningOfferActive,
  NEW_YEAR_OFFER_ENDS_AT,
  NEW_YEAR_OFFER_PERCENT,
  NEW_YEAR_OFFER_STARTS_AT,
  OFFER_ENDS_AT,
  OFFER_SWITCH_AT,
  OFFER_TIMEZONE,
  type FirstCleaningOfferType,
} from "@/lib/offers/first-cleaning-offer";
import type { CalculationInput, CalculationResult } from "@/lib/pricing/types";

export const OFFER_REFRESH_REQUIRED_MESSAGE =
  "This promotional offer is no longer available for booking. Please request a refreshed quote to see current pricing before payment.";

export const INVALID_OFFER_CLOCK_MESSAGE =
  "We couldn't verify this quote's original offer terms. Please request a refreshed quote.";

/**
 * Earliest instant the application could have issued a trusted quote.
 * Dates before this (including epoch / 1970) are rejected — they must never
 * select the launch 30% promotion via an invented clock.
 */
function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  millisecond: number
): Date {
  // Mirror first-cleaning-offer.ts's converter for the supported-history bound
  // without exporting the private helper. DST-safe via two-pass offset.
  const getOffsetMs = (utcDate: Date): number => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: OFFER_TIMEZONE,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(utcDate);
    const lookup: Record<string, number> = {};
    for (const part of parts) {
      if (part.type !== "literal") lookup[part.type] = Number(part.value);
    }
    const asUtc = Date.UTC(
      lookup.year,
      lookup.month - 1,
      lookup.day,
      lookup.hour === 24 ? 0 : lookup.hour,
      lookup.minute,
      lookup.second
    );
    return asUtc - utcDate.getTime();
  };
  let utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  for (let i = 0; i < 2; i++) {
    const offset = getOffsetMs(new Date(utcGuess));
    utcGuess = Date.UTC(year, month - 1, day, hour, minute, second) - offset;
  }
  return new Date(utcGuess + millisecond);
}

export const EARLIEST_SUPPORTED_QUOTE_INSTANT = zonedTimeToUtc(2026, 1, 1, 0, 0, 0, 0);

/** Absolute upper bound for trusted quote-origin instants (not tied to bookingNow). */
export const LATEST_SUPPORTED_QUOTE_INSTANT = zonedTimeToUtc(2027, 12, 31, 23, 59, 59, 999);

export type ResolveQuoteOfferFailureReason =
  | "invalid_offer_clock"
  | "december_booking_deadline_passed"
  | "december_booking_window_not_open"
  | "newyear_offer_not_active";

export type ResolveQuoteOfferResult =
  | {
      ok: true;
      /**
       * Trusted quote-origin instant for audit / calculatedAt — NEVER a
       * fabricated canonical mid-phase date. Revised estimates apply the
       * locked percent via CalculationInput.lockedFirstCleaningOfferPercent
       * instead of reconstructing history through asOf.
       */
      asOf: Date;
      /** Trusted offer percent from the saved snapshot (or derived when snapshot percent is absent but non-launch). */
      lockedOfferPercent: number | null;
      offerType: FirstCleaningOfferType | null;
      /** Wall-clock instant used for December booking-window checks. */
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
  /** Booking wall clock (server). Defaults to now. December 20% requires this inside [OFFER_SWITCH_AT, OFFER_ENDS_AT). */
  bookingNow?: Date;
  /** Test-only override of NEW_YEAR_OFFER_ENDS_AT to simulate turning the 15% offer off. */
  newYearEndsAt?: Date | null;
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

/**
 * True when the instant falls inside the application's supported quote
 * history. Rejects epoch/1970 and far-future clocks. Upper bound is absolute
 * (not bookingNow-relative) so a saved December asOf can still be evaluated
 * against the Dec 1 start gate when bookingNow is earlier.
 */
export function isWithinSupportedQuoteHistory(instant: Date): boolean {
  const ms = instant.getTime();
  if (!Number.isFinite(ms)) return false;
  if (ms < EARLIEST_SUPPORTED_QUOTE_INSTANT.getTime()) return false;
  if (ms > LATEST_SUPPORTED_QUOTE_INSTANT.getTime()) return false;
  return true;
}

function pickTrustedInstantInHistory(candidates: Array<Date | null>): Date | null {
  for (const candidate of candidates) {
    if (candidate && isWithinSupportedQuoteHistory(candidate)) {
      return candidate;
    }
  }
  return null;
}

function derivePercentFromAsOf(asOf: Date): { percent: number | null; offerType: FirstCleaningOfferType | null } {
  const offer = getActiveFirstCleaningOffer(asOf);
  if (!offer) {
    return { percent: null, offerType: null };
  }
  return { percent: offer.percent, offerType: offer.offerType };
}

/**
 * Infer a launch/standard/december percent from saved dollar amounts when the
 * explicit percent field is missing. first_cleaning discountProgram alone is
 * never enough to prove August's 30%.
 */
function inferPercentFromSavedAmounts(
  snapshotResult: CalculationResult
): { percent: number | null; offerType: FirstCleaningOfferType | null } {
  const discount = snapshotResult.firstCleaningDiscount;
  const subtotal = snapshotResult.cleaningSubtotal;
  if (typeof discount !== "number" || !(discount > 0) || typeof subtotal !== "number" || !(subtotal > 0)) {
    return { percent: null, offerType: null };
  }
  const ratio = discount / subtotal;
  const near = (target: number) => Math.abs(ratio - target) <= 0.01;
  if (near(0.3)) return { percent: 30, offerType: "launch" };
  if (near(0.25)) return { percent: 25, offerType: "standard" };
  if (near(0.2)) return { percent: 20, offerType: "december" };
  if (near(0.15)) return { percent: NEW_YEAR_OFFER_PERCENT, offerType: "newyear" };
  return { percent: null, offerType: null };
}

/**
 * Lock the offer percent from the saved snapshot when present. An old asOf
 * alone is never enough to invent August's 30% — the snapshot must show an
 * explicit saved percentage or sufficient saved dollar amounts.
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
        saved === 30
          ? "launch"
          : saved === 25
            ? "standard"
            : saved === 20
              ? "december"
              : saved === NEW_YEAR_OFFER_PERCENT
                ? "newyear"
                : derived.offerType;
      return { percent: saved, offerType };
    }
    // Explicit null on the saved result — do not invent a percent from asOf,
    // especially not a 30% launch offer from an old timestamp alone.
    if (saved === null) {
      return { percent: null, offerType: null };
    }
  }

  // Snapshot missing the percent field: never invent launch 30% from asOf or
  // from discountProgram === "first_cleaning" alone. Require sufficient saved
  // dollar amounts that imply ~30% (or 25%/20%).
  if (snapshotResult) {
    const inferred = inferPercentFromSavedAmounts(snapshotResult);
    if (inferred.percent !== null) {
      return inferred;
    }
  }

  if (derived.offerType === "launch") {
    // asOf alone in the launch window is not enough without percent/amounts.
    return { percent: null, offerType: null };
  }

  if (derived.offerType === "newyear") {
    // Same rule for the New Year offer: a snapshot without a saved percent
    // and without saved discount amounts (for example a quote saved with no
    // offer) is never upgraded to 15% from its timestamp alone.
    return { percent: null, offerType: null };
  }

  return derived;
}

/**
 * Resolve the offer clock and locked percent for booking / preview.
 *
 * - November (standard 25%) and launch (30%, only with explicit percent or
 *   sufficient saved amounts) quotes keep their terms when booked later.
 * - December 20% requires the booking wall clock inside
 *   [OFFER_SWITCH_AT, OFFER_ENDS_AT) — a saved December date / 20% snapshot
 *   cannot activate 20% before Dec 1 CT.
 * - Malformed or out-of-range asOf falls back to snapshot calculatedAt, then
 *   quote created_at. Epoch / 1970 never selects launch 30%.
 */
export function resolveQuoteOfferAsOf(
  baseInput: CalculationInput,
  options: ResolveQuoteOfferOptions = {}
): ResolveQuoteOfferResult {
  const bookingNow = options.bookingNow ?? new Date();

  const fromInput = parseTrustedOfferInstant(baseInput.asOf as unknown);
  const fromCalculatedAt = parseTrustedOfferInstant(options.snapshotResult?.calculatedAt);
  const fromCreatedAt = parseTrustedOfferInstant(options.quoteCreatedAt);

  const trustedInstant = pickTrustedInstantInHistory([fromInput, fromCalculatedAt, fromCreatedAt]);
  if (!trustedInstant) {
    return { ok: false, reason: "invalid_offer_clock", message: INVALID_OFFER_CLOCK_MESSAGE };
  }

  const locked = resolveLockedOfferPercent(trustedInstant, options.snapshotResult);

  // December promotional quotes: booking wall clock must fall inside the
  // December window. Start checkout before OFFER_ENDS_AT; a separate
  // Stripe expires_at (+30 min) covers finishing after midnight when the
  // session was already opened.
  if (locked.percent === 20 || locked.offerType === "december") {
    if (bookingNow.getTime() < OFFER_SWITCH_AT.getTime()) {
      return {
        ok: false,
        reason: "december_booking_window_not_open",
        message: OFFER_REFRESH_REQUIRED_MESSAGE,
      };
    }
    if (bookingNow.getTime() >= OFFER_ENDS_AT.getTime()) {
      return {
        ok: false,
        reason: "december_booking_deadline_passed",
        message: OFFER_REFRESH_REQUIRED_MESSAGE,
      };
    }
  }

  // New Year 15% quotes: honored only while the 15% offer is active at the
  // booking wall clock. If it is turned off (NEW_YEAR_OFFER_ENDS_AT set),
  // unpaid ordinary quotes must request a refreshed quote — never a silent
  // reprice. Already-open Stripe sessions are reused without this gate, as
  // for December.
  if (locked.percent === NEW_YEAR_OFFER_PERCENT || locked.offerType === "newyear") {
    const newYearEndsAt = options.newYearEndsAt !== undefined ? options.newYearEndsAt : NEW_YEAR_OFFER_ENDS_AT;
    if (
      bookingNow.getTime() < NEW_YEAR_OFFER_STARTS_AT.getTime() ||
      !isNewYearFirstCleaningOfferActive(bookingNow, newYearEndsAt)
    ) {
      return {
        ok: false,
        reason: "newyear_offer_not_active",
        message: OFFER_REFRESH_REQUIRED_MESSAGE,
      };
    }
  }

  return {
    ok: true,
    asOf: trustedInstant,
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
 * Stripe Checkout `expires_at` for a December 20% booking session:
 * session creation time + 30 minutes. Reuse must never extend this — callers
 * pass the original creation instant only when creating a new session.
 * Returns null when the booking wall clock is already at/after OFFER_ENDS_AT
 * (no new promotional December session).
 */
export function decemberOfferCheckoutExpiresAtUnix(sessionCreatedAt: Date = new Date()): number | null {
  if (sessionCreatedAt.getTime() >= OFFER_ENDS_AT.getTime()) {
    return null;
  }
  return Math.floor(sessionCreatedAt.getTime() / 1000) + 30 * 60;
}
