export type HolidayPhase = "christmas" | "newYearAccents" | "newYear";

export interface HolidayPhaseInfo {
  phase: HolidayPhase;
  line: string;
  showAccents: boolean;
}

/**
 * Automatic Christmas / New Year hero schedule (America/Chicago, CST = UTC-6).
 * Independent of first-cleaning offers and pricing.
 */
export const HOLIDAY_NEW_YEAR_START_MS = Date.parse("2027-01-01T06:00:00.000Z");
export const HOLIDAY_ACCENTS_END_MS = Date.parse("2027-01-03T06:00:00.000Z");
export const HOLIDAY_SEASON_END_MS = Date.parse("2027-01-08T06:00:00.000Z");

export const HOLIDAY_CHRISTMAS_LINE =
  "A little holiday sparkle. A beautifully clean home.";
export const HOLIDAY_NEW_YEAR_LINE = "A fresh start for the New Year.";

export function getHolidayPhase(now: Date): HolidayPhaseInfo | null {
  const nowMs = now.getTime();

  if (nowMs < HOLIDAY_NEW_YEAR_START_MS) {
    return {
      phase: "christmas",
      line: HOLIDAY_CHRISTMAS_LINE,
      showAccents: true,
    };
  }

  if (nowMs < HOLIDAY_ACCENTS_END_MS) {
    return {
      phase: "newYearAccents",
      line: HOLIDAY_NEW_YEAR_LINE,
      showAccents: true,
    };
  }

  if (nowMs < HOLIDAY_SEASON_END_MS) {
    return {
      phase: "newYear",
      line: HOLIDAY_NEW_YEAR_LINE,
      showAccents: false,
    };
  }

  return null;
}

export function getNextHolidayBoundaryMs(now: Date): number | null {
  const nowMs = now.getTime();

  if (nowMs < HOLIDAY_NEW_YEAR_START_MS) {
    return HOLIDAY_NEW_YEAR_START_MS;
  }

  if (nowMs < HOLIDAY_ACCENTS_END_MS) {
    return HOLIDAY_ACCENTS_END_MS;
  }

  if (nowMs < HOLIDAY_SEASON_END_MS) {
    return HOLIDAY_SEASON_END_MS;
  }

  return null;
}
