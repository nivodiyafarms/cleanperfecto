// Centralized source of truth for the first-cleaning promotional offer.
// No secrets, no I/O — safe to import from Server Components, Server
// Actions, Client Components, and tests alike. A future quote calculator
// and eligibility service should call `getActiveFirstCleaningOffer` rather
// than duplicating the percentages or deadline.

import type { CleaningType } from "@/lib/pricing/types";

export const LAUNCH_OFFER_PERCENT = 30;
export const STANDARD_OFFER_PERCENT = 25;
/** Dec 1, 2026 through Dec 31, 2026: 20% first-cleaning discount for all cleaning types. */
export const DECEMBER_OFFER_PERCENT = 20;
export const OFFER_TIMEZONE = "America/Chicago";

function getTimeZoneOffsetMs(utcDate: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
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
    if (part.type !== "literal") {
      lookup[part.type] = Number(part.value);
    }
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
}

// Converts a wall-clock date/time in `timeZone` to the UTC instant it
// represents. Iterates twice because the correct offset can itself depend
// on which side of a DST transition the resulting instant falls on.
// Milliseconds are deliberately excluded from the offset iteration (the
// Intl formatter used inside getTimeZoneOffsetMs is second-granularity, so
// feeding it a sub-second guess would silently truncate and skew the
// result by up to ~1s) and added back once the whole-second instant has
// converged, since no real IANA zone changes offset within a second.
function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  millisecond: number,
  timeZone: string
): Date {
  let utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  for (let i = 0; i < 2; i++) {
    const offset = getTimeZoneOffsetMs(new Date(utcGuess), timeZone);
    utcGuess = Date.UTC(year, month - 1, day, hour, minute, second) - offset;
  }
  return new Date(utcGuess + millisecond);
}

/** August 31, 2026, 11:59:59.999 PM America/Chicago — inclusive end of the launch offer. */
export const LAUNCH_OFFER_ENDS_AT = zonedTimeToUtc(2026, 8, 31, 23, 59, 59, 999, OFFER_TIMEZONE);

/**
 * December 1, 2026, 00:00:00.000 AM America/Chicago — the instant the standard
 * 25%-all-types offer switches to the December 20%-all-types offer. Before this
 * instant, eligible customers see 25% off all cleaning types (standard, deep,
 * move) with a countdown to Nov 30. At/after this instant (and before
 * OFFER_ENDS_AT), all types get 20% off with a countdown to Dec 31.
 */
export const OFFER_SWITCH_AT = zonedTimeToUtc(2026, 12, 1, 0, 0, 0, 0, OFFER_TIMEZONE);

/**
 * January 1, 2027, 00:00:00.000 AM America/Chicago — exclusive end of the
 * December 20% first-cleaning offer. This is also the instant the New Year
 * 15% first-cleaning offer starts. Keep this as the December end — do not
 * move it to turn the New Year offer off.
 */
export const OFFER_ENDS_AT = zonedTimeToUtc(2027, 1, 1, 0, 0, 0, 0, OFFER_TIMEZONE);

/** January 1, 2027, 00:00:00.000 AM America/Chicago — start of the New Year 15% offer. Same instant as the December end. */
export const NEW_YEAR_OFFER_STARTS_AT = OFFER_ENDS_AT;

/** New Year 2027 first-cleaning discount for new customers. */
export const NEW_YEAR_OFFER_PERCENT = 15;

/**
 * Optional exclusive end of the New Year 15% offer.
 * `null` means the offer has no scheduled end and stays active until it is
 * turned off. To turn it off later, set this to the Central Time instant it
 * should stop (for example `zonedTimeToUtc(2027, 3, 1, 0, 0, 0, 0, OFFER_TIMEZONE)`
 * for March 1, 2027, 12:00 AM CT) in a small Preview change, then release it.
 * This end is never shown to customers: the New Year offer has no end date
 * and no countdown.
 */
export const NEW_YEAR_OFFER_ENDS_AT: Date | null = null;

export type FirstCleaningOfferType = "launch" | "standard" | "december" | "newyear";

/** Which service types are eligible for the first-cleaning discount. */
export type EligibleServices = "all";

export interface ActiveFirstCleaningOffer {
  percent: number;
  offerType: FirstCleaningOfferType;
  isLaunchActive: boolean;
  showCountdown: boolean;
  /**
   * ISO instant the offer expires at (countdown target), or null when the
   * offer has no customer-facing end date (New Year offer).
   */
  expiresAt: string | null;
  offerVersion: string;
  /**
   * Which cleaning types are eligible for the first-cleaning discount.
   * All active phases use "all" (standard, deep, and move).
   */
  eligibleServices: EligibleServices;
}

const LAUNCH_OFFER: ActiveFirstCleaningOffer = {
  percent: LAUNCH_OFFER_PERCENT,
  offerType: "launch",
  isLaunchActive: true,
  showCountdown: true,
  expiresAt: LAUNCH_OFFER_ENDS_AT.toISOString(),
  offerVersion: "first-cleaning-launch-2026-08",
  eligibleServices: "all",
};

const STANDARD_OFFER: ActiveFirstCleaningOffer = {
  percent: STANDARD_OFFER_PERCENT,
  offerType: "standard",
  isLaunchActive: false,
  showCountdown: true,
  expiresAt: OFFER_SWITCH_AT.toISOString(),
  offerVersion: "first-cleaning-standard-2026-09",
  eligibleServices: "all",
};

const NEW_YEAR_OFFER: ActiveFirstCleaningOffer = {
  percent: NEW_YEAR_OFFER_PERCENT,
  offerType: "newyear",
  isLaunchActive: false,
  showCountdown: false,
  expiresAt: null,
  offerVersion: "first-cleaning-newyear-2027-01",
  eligibleServices: "all",
};

const DECEMBER_OFFER: ActiveFirstCleaningOffer = {
  percent: DECEMBER_OFFER_PERCENT,
  offerType: "december",
  isLaunchActive: false,
  showCountdown: true,
  expiresAt: OFFER_ENDS_AT.toISOString(),
  offerVersion: "first-cleaning-december-2026-12",
  eligibleServices: "all",
};

export interface FirstCleaningOfferOptions {
  /**
   * Test-only override of NEW_YEAR_OFFER_ENDS_AT, so tests can simulate
   * turning the New Year offer off. Production callers omit it.
   */
  newYearEndsAt?: Date | null;
}

/** True while the New Year 15% offer is active at `now`. */
export function isNewYearFirstCleaningOfferActive(
  now: Date,
  newYearEndsAt: Date | null = NEW_YEAR_OFFER_ENDS_AT
): boolean {
  const ms = now.getTime();
  if (ms < NEW_YEAR_OFFER_STARTS_AT.getTime()) return false;
  if (newYearEndsAt && ms >= newYearEndsAt.getTime()) return false;
  return true;
}

/**
 * Determines the active first-cleaning offer for a given instant.
 * Pure and deterministic — pass a frozen/mocked `now` in tests.
 * From Jan 1, 2027 00:00 CT the New Year 15% offer is active until
 * NEW_YEAR_OFFER_ENDS_AT (no end while that is null). Returns null when no
 * first-cleaning offer is active.
 */
export function getActiveFirstCleaningOffer(
  now: Date,
  options: FirstCleaningOfferOptions = {}
): ActiveFirstCleaningOffer | null {
  if (now.getTime() <= LAUNCH_OFFER_ENDS_AT.getTime()) {
    return LAUNCH_OFFER;
  }
  if (now.getTime() < OFFER_SWITCH_AT.getTime()) {
    return STANDARD_OFFER;
  }
  if (now.getTime() < OFFER_ENDS_AT.getTime()) {
    return DECEMBER_OFFER;
  }
  const newYearEndsAt = options.newYearEndsAt !== undefined ? options.newYearEndsAt : NEW_YEAR_OFFER_ENDS_AT;
  if (isNewYearFirstCleaningOfferActive(now, newYearEndsAt)) {
    return NEW_YEAR_OFFER;
  }
  return null;
}

/**
 * Checkout policy for every configured first-cleaning offer.
 * - `honored_commitment`: saved quotes keep their terms whenever booked.
 * - `booking_window`: a NEW checkout may only be opened inside
 *   [startsAt, endsAt); `endsAt: null` is open-ended.
 * A future offer must add an entry here. A type with no entry is treated as
 * invalid by checkout and settlement validation.
 */
export type FirstCleaningOfferCheckoutPolicy =
  | { kind: "honored_commitment"; percent: number }
  | { kind: "booking_window"; percent: number; startsAt: Date; endsAt: Date | null };

export const FIRST_CLEANING_OFFER_CHECKOUT_POLICIES: Readonly<
  Record<FirstCleaningOfferType, FirstCleaningOfferCheckoutPolicy>
> = {
  launch: { kind: "honored_commitment", percent: LAUNCH_OFFER_PERCENT },
  standard: { kind: "honored_commitment", percent: STANDARD_OFFER_PERCENT },
  december: { kind: "booking_window", percent: DECEMBER_OFFER_PERCENT, startsAt: OFFER_SWITCH_AT, endsAt: OFFER_ENDS_AT },
  newyear: {
    kind: "booking_window",
    percent: NEW_YEAR_OFFER_PERCENT,
    startsAt: NEW_YEAR_OFFER_STARTS_AT,
    endsAt: NEW_YEAR_OFFER_ENDS_AT,
  },
};

/** The configured checkout policy, or null for an unknown offer type. */
export function getFirstCleaningOfferCheckoutPolicy(
  offerType: string | null | undefined,
  options: FirstCleaningOfferOptions = {}
): FirstCleaningOfferCheckoutPolicy | null {
  if (!offerType || !Object.prototype.hasOwnProperty.call(FIRST_CLEANING_OFFER_CHECKOUT_POLICIES, offerType)) {
    return null;
  }
  const policy = FIRST_CLEANING_OFFER_CHECKOUT_POLICIES[offerType as FirstCleaningOfferType];
  if (offerType === "newyear" && policy.kind === "booking_window" && options.newYearEndsAt !== undefined) {
    return { ...policy, endsAt: options.newYearEndsAt };
  }
  return policy;
}

/** The configured offer type carrying `percent`, or null when none does. */
export function findFirstCleaningOfferTypeByPercent(percent: number): FirstCleaningOfferType | null {
  const entries = Object.entries(FIRST_CLEANING_OFFER_CHECKOUT_POLICIES) as Array<
    [FirstCleaningOfferType, FirstCleaningOfferCheckoutPolicy]
  >;
  return entries.find(([, policy]) => policy.percent === percent)?.[0] ?? null;
}

/**
 * Determines whether the given cleaning type is eligible for the first-cleaning
 * offer at the specified instant. All active offer phases apply to every
 * cleaning type (standard, deep, move). When no offer is active, none are eligible.
 */
export function isServiceEligibleForFirstCleaningOffer(
  now: Date,
  cleaningType: CleaningType
): boolean {
  const offer = getActiveFirstCleaningOffer(now);
  if (!offer) {
    return false;
  }
  // Keep the cleaningType parameter for call-site stability / future restrictions;
  // all current phases treat every type the same.
  void cleaningType;
  return offer.eligibleServices === "all";
}

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

/** Whole days/hours/minutes/seconds remaining until `expiresAt`, floored at zero. */
export function getCountdownParts(now: Date, expiresAt: string): CountdownParts {
  const remainingMs = Math.max(0, new Date(expiresAt).getTime() - now.getTime());
  const totalSeconds = Math.floor(remainingMs / 1000);
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}

export function formatCountdown(parts: CountdownParts): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${parts.days}d ${pad(parts.hours)}h ${pad(parts.minutes)}m ${pad(parts.seconds)}s remaining`;
}

/** Customer-facing cleaning types the engine can discount automatically. */
export const FIRST_CLEANING_ELIGIBLE_SERVICE_LABELS = [
  "Standard",
  "Deep",
  "Move-In/Move-Out",
] as const;

export const DECEMBER_BOOKING_DEADLINE_COPY =
  "Start checkout by Dec 31, 2026, 11:59 PM Central; complete within 30 minutes.";

export const DECEMBER_OFFER_HEADLINE =
  "A Christmas gift from us: save up to 20% on your first cleaning.";

export const DECEMBER_OFFER_SUPPORTING = "Book during December 2026.";

export const DECEMBER_OFFER_QUALIFICATION =
  "New customers. $99 minimum service total. Discount applies to eligible cleaning charges; excludes add-ons.";

export const NEW_YEAR_OFFER_HEADLINE =
  "New Year offer: save up to 15% on your first cleaning.";

export const NEW_YEAR_OFFER_SUPPORTING = "New Year offer for new customers.";

/** Shown instead of an end date: the New Year offer has no scheduled end. */
export const NEW_YEAR_OFFER_TIMING_LABEL = "Limited-time offer";

export const DECEMBER_TERMS_BOOKING_WINDOW =
  "For new customers who start an eligible checkout by December 31, 2026, 11:59 PM Central Time and complete that checkout within 30 minutes. The cleaning may take place later, subject to availability. Cannot combine with other offers.";

/** Format a saved discount line for confirmations / emails — never a live generic offer. */
export function formatSavedFirstCleaningDiscountLine(percent: number, discountAmount: number): string {
  const amount = discountAmount.toFixed(2);
  return `First-cleaning offer saved: ${percent}% off ($${amount} discount applied to eligible cleaning charges).`;
}
