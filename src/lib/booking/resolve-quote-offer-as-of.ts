import {
  findFirstCleaningOfferTypeByPercent,
  getActiveFirstCleaningOffer,
  getFirstCleaningOfferCheckoutPolicy,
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
 * Customer-facing recovery copy when a first-cleaning-discounted Checkout
 * Session expired and a new discounted session can no longer be created.
 * Distinct from OFFER_REFRESH_REQUIRED_MESSAGE so the customer knows their
 * prior checkout timed out (not only that the offer calendar moved on).
 */
export const CHECKOUT_EXPIRED_REFRESH_MESSAGE =
  "Your checkout has expired. Please refresh your quote to see current pricing.";

/**
 * Technical Stripe Checkout Session lifetime for first-cleaning promo
 * sessions: **31 minutes (1,860 seconds)**.
 *
 * Stripe requires `expires_at` ≥ creation + 30 minutes. The extra minute
 * absorbs clock skew and network latency between our "now" and Stripe's
 * session `created` timestamp so creates are not rejected for being under
 * the 30-minute minimum. That is ~1 minute of potential customer grace
 * beyond the advertised 30-minute completion window — document for owner
 * approval before release.
 */
export const FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS = 31 * 60;

/**
 * Thrown when an expired/invalid discounted Checkout Session cannot be
 * replaced because the promotional window (or eligibility) no longer allows
 * a new discounted session. Callers map this to `offer_refresh_required`.
 */
export class CheckoutExpiredRefreshError extends Error {
  constructor(message: string = CHECKOUT_EXPIRED_REFRESH_MESSAGE) {
    super(message);
    this.name = "CheckoutExpiredRefreshError";
  }
}

/** Open session amount/currency mismatch — do not silently replace. */
export class CheckoutSessionConflictError extends Error {
  constructor(
    message: string = "Your existing checkout doesn't match the current authorized amount. Please contact CleanPerfecto so we can safely continue — we will not open a second payment session automatically."
  ) {
    super(message);
    this.name = "CheckoutSessionConflictError";
  }
}

/** Completed or still-processing payment — never open another payable session. */
export class CheckoutAlreadySettlingError extends Error {
  constructor(
    message: string = "A payment for this booking is already completed or still processing. Please wait or contact CleanPerfecto — we will not start a second checkout."
  ) {
    super(message);
    this.name = "CheckoutAlreadySettlingError";
  }
}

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
  // Stripe expires_at (+31 min) covers finishing after midnight when the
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
 * True when NEW Stripe Checkout sessions for this locked first-cleaning offer
 * should receive `expires_at = creation + 31 minutes` (see TTL constant).
 * Driven by FIRST_CLEANING_OFFER_CHECKOUT_POLICIES; historical launch (30%)
 * and standard (25%) commitments keep their prior booking rules.
 */
export function shouldApplyFirstCleaningOfferCheckoutExpiry(
  lockedOfferPercent: number | null,
  offerType: FirstCleaningOfferType | null
): boolean {
  if (lockedOfferPercent == null || !(lockedOfferPercent > 0)) {
    return false;
  }
  return getFirstCleaningOfferCheckoutPolicy(offerType)?.kind === "booking_window";
}

/**
 * Stripe Checkout `expires_at` for a first-cleaning-discounted session:
 * wall-clock at create time + 31 minutes. Call this immediately before
 * `checkout.sessions.create` (after DB/customer lookups). Reuse must never
 * extend an existing session's expires_at.
 */
export function firstCleaningOfferCheckoutExpiresAtUnix(sessionCreatedAt: Date = new Date()): number {
  return Math.floor(sessionCreatedAt.getTime() / 1000) + FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS;
}

/**
 * December-specific wrapper kept for existing call sites/tests: same TTL,
 * but returns null when the booking wall clock is already at/after
 * OFFER_ENDS_AT (no new promotional December session). Prefer
 * firstCleaningOfferCheckoutExpiresAtUnix + shouldApply… for new code.
 */
export function decemberOfferCheckoutExpiresAtUnix(sessionCreatedAt: Date = new Date()): number | null {
  if (sessionCreatedAt.getTime() >= OFFER_ENDS_AT.getTime()) {
    return null;
  }
  return firstCleaningOfferCheckoutExpiresAtUnix(sessionCreatedAt);
}

/**
 * Whether a Checkout Session's *creation* instant fell inside the promotional
 * booking window for the locked offer. Webhooks must pass `session.created`
 * (never the webhook arrival time / Date.now()) so a delayed ACH settlement
 * or late webhook delivery never fails this check for a legitimate payment.
 *
 * Windows come from the shared offer configuration. An unknown offer type,
 * or a percent that does not match the configured offer, is invalid.
 */
export function wasCheckoutSessionCreatedInsideOfferWindow(
  sessionCreatedAt: Date,
  lockedOfferPercent: number | null,
  offerType: FirstCleaningOfferType | null,
  options: { newYearEndsAt?: Date | null } = {}
): boolean {
  if (lockedOfferPercent == null) return true;
  const policy = getFirstCleaningOfferCheckoutPolicy(offerType, options);
  if (!policy || policy.percent !== lockedOfferPercent) return false;
  if (policy.kind === "honored_commitment") return true;

  const ms = sessionCreatedAt.getTime();
  if (!Number.isFinite(ms)) return false;
  return ms >= policy.startsAt.getTime() && (policy.endsAt === null || ms < policy.endsAt.getTime());
}

/**
 * The offer a website checkout froze onto its booking order. Only the
 * normal and prepaid website checkout actions write
 * `lockedFirstCleaningOfferPercent`; agreed-quote bookings copy their
 * negotiated snapshot verbatim and never carry it, so they resolve to null.
 */
export function resolveAuthorizedCheckoutOffer(
  snapshotInput: CalculationInput | null | undefined
): { percent: number; offerType: FirstCleaningOfferType | null } | null {
  const percent = snapshotInput?.lockedFirstCleaningOfferPercent;
  if (typeof percent !== "number" || !(percent > 0)) return null;
  const asOf = parseTrustedOfferInstant(snapshotInput?.asOf as unknown);
  const atQuote = asOf ? getActiveFirstCleaningOffer(asOf) : null;
  const offerType = atQuote?.percent === percent ? atQuote.offerType : findFirstCleaningOfferTypeByPercent(percent);
  return { percent, offerType };
}

/**
 * Cross-check Stripe amount_subtotal (cents) against the authorized attempt
 * amount (dollars). For payable sessions, **missing either side fails** —
 * never treat absence as agreement.
 */
export function sessionMatchesAuthorizedAmount(
  authorizedAmountDollars: number | null | undefined,
  sessionAmountSubtotalCents: number | null | undefined,
  options: { requireAmounts?: boolean } = {}
): boolean {
  const requireAmounts = options.requireAmounts === true;
  if (authorizedAmountDollars == null || sessionAmountSubtotalCents == null) {
    return !requireAmounts;
  }
  if (!Number.isFinite(authorizedAmountDollars) || !Number.isFinite(sessionAmountSubtotalCents)) {
    return !requireAmounts;
  }
  const authorizedCents = Math.round(authorizedAmountDollars * 100);
  return authorizedCents === sessionAmountSubtotalCents;
}

/**
 * True when a live open session's lifetime is too long to reuse for a
 * newly time-limited promotional checkout (legacy ~24h sessions).
 */
export function isOverlongLegacySessionForPromoCheckout(
  liveSession: { created?: number | null; expires_at?: number | null },
  nowUnix: number = Math.floor(Date.now() / 1000)
): boolean {
  if (typeof liveSession.expires_at !== "number") {
    return true;
  }
  const created = typeof liveSession.created === "number" ? liveSession.created : nowUnix;
  const lifetimeSeconds = liveSession.expires_at - created;
  // Allow a small skew above our technical TTL; anything near Stripe's
  // default day-long lifetime must not be reused for promo checkouts.
  return lifetimeSeconds > FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS + 120;
}

/**
 * Final gate before a new website Checkout Session: re-resolves the quote's
 * offer at `now` and requires the locked offer to be inside its configured
 * window. Returns the customer message when the session must not be created.
 */
export function checkoutOfferRefusalMessage(
  baseInput: CalculationInput,
  options: ResolveQuoteOfferOptions & { bookingNow: Date }
): string | null {
  const resolved = resolveQuoteOfferAsOf(baseInput, options);
  if (!resolved.ok) return resolved.message;
  return wasCheckoutSessionCreatedInsideOfferWindow(options.bookingNow, resolved.lockedOfferPercent, resolved.offerType, {
    newYearEndsAt: options.newYearEndsAt,
  })
    ? null
    : OFFER_REFRESH_REQUIRED_MESSAGE;
}
