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
 * December 20% first-cleaning offer. At/after this instant there is no
 * first-cleaning offer (recurring savings are unchanged).
 */
export const OFFER_ENDS_AT = zonedTimeToUtc(2027, 1, 1, 0, 0, 0, 0, OFFER_TIMEZONE);

export type FirstCleaningOfferType = "launch" | "standard" | "december";

/** Which service types are eligible for the first-cleaning discount. */
export type EligibleServices = "all";

export interface ActiveFirstCleaningOffer {
  percent: number;
  offerType: FirstCleaningOfferType;
  isLaunchActive: boolean;
  showCountdown: boolean;
  /** ISO instant the offer expires at (countdown target). */
  expiresAt: string;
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

const DECEMBER_OFFER: ActiveFirstCleaningOffer = {
  percent: DECEMBER_OFFER_PERCENT,
  offerType: "december",
  isLaunchActive: false,
  showCountdown: true,
  expiresAt: OFFER_ENDS_AT.toISOString(),
  offerVersion: "first-cleaning-december-2026-12",
  eligibleServices: "all",
};

/**
 * Determines the active first-cleaning offer for a given instant.
 * Pure and deterministic — pass a frozen/mocked `now` in tests.
 * Returns null when no first-cleaning offer is active (at/after OFFER_ENDS_AT).
 */
export function getActiveFirstCleaningOffer(now: Date): ActiveFirstCleaningOffer | null {
  if (now.getTime() <= LAUNCH_OFFER_ENDS_AT.getTime()) {
    return LAUNCH_OFFER;
  }
  if (now.getTime() < OFFER_SWITCH_AT.getTime()) {
    return STANDARD_OFFER;
  }
  if (now.getTime() < OFFER_ENDS_AT.getTime()) {
    return DECEMBER_OFFER;
  }
  return null;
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
  "New customers. $99 minimum service total. Discount applies to eligible cleaning charges; excludes add-ons. See terms.";

export const DECEMBER_TERMS_BOOKING_WINDOW =
  "For new customers who start an eligible checkout by December 31, 2026, 11:59 PM Central Time and complete that checkout within 30 minutes. The cleaning may take place later, subject to availability. Cannot combine with other offers.";

/** Format a saved discount line for confirmations / emails — never a live generic offer. */
export function formatSavedFirstCleaningDiscountLine(percent: number, discountAmount: number): string {
  const amount = discountAmount.toFixed(2);
  return `First-cleaning offer saved: ${percent}% off ($${amount} discount applied to eligible cleaning charges).`;
}
