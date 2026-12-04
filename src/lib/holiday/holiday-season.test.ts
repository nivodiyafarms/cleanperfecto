import { describe, expect, it } from "vitest";
import {
  getHolidayPhase,
  getNextHolidayBoundaryMs,
  HOLIDAY_ACCENTS_END_MS,
  HOLIDAY_CHRISTMAS_LINE,
  HOLIDAY_NEW_YEAR_LINE,
  HOLIDAY_NEW_YEAR_START_MS,
  HOLIDAY_SEASON_END_MS,
} from "./holiday-season";

describe("getHolidayPhase", () => {
  it("returns christmas phase with accents for a mid-December date", () => {
    const result = getHolidayPhase(new Date("2026-12-15T18:00:00.000Z"));
    expect(result).toEqual({
      phase: "christmas",
      line: HOLIDAY_CHRISTMAS_LINE,
      showAccents: true,
    });
  });

  it("returns christmas phase with accents at 2027-01-01T05:59:59.999Z (Dec 31 11:59:59.999 PM CT)", () => {
    const result = getHolidayPhase(new Date("2027-01-01T05:59:59.999Z"));
    expect(result).toEqual({
      phase: "christmas",
      line: HOLIDAY_CHRISTMAS_LINE,
      showAccents: true,
    });
  });

  it("switches to newYearAccents at 2027-01-01T06:00:00.000Z (Jan 1 12:00:00 AM CT)", () => {
    const result = getHolidayPhase(new Date("2027-01-01T06:00:00.000Z"));
    expect(result).toEqual({
      phase: "newYearAccents",
      line: HOLIDAY_NEW_YEAR_LINE,
      showAccents: true,
    });
  });

  it("keeps newYearAccents at 2027-01-03T05:59:59.999Z (Jan 2 11:59:59.999 PM CT)", () => {
    const result = getHolidayPhase(new Date("2027-01-03T05:59:59.999Z"));
    expect(result).toEqual({
      phase: "newYearAccents",
      line: HOLIDAY_NEW_YEAR_LINE,
      showAccents: true,
    });
  });

  it("turns off accents for newYear at 2027-01-03T06:00:00.000Z (Jan 3 12:00:00 AM CT)", () => {
    const result = getHolidayPhase(new Date("2027-01-03T06:00:00.000Z"));
    expect(result).toEqual({
      phase: "newYear",
      line: HOLIDAY_NEW_YEAR_LINE,
      showAccents: false,
    });
  });

  it("keeps newYear without accents at 2027-01-08T05:59:59.999Z (Jan 7 11:59:59.999 PM CT)", () => {
    const result = getHolidayPhase(new Date("2027-01-08T05:59:59.999Z"));
    expect(result).toEqual({
      phase: "newYear",
      line: HOLIDAY_NEW_YEAR_LINE,
      showAccents: false,
    });
  });

  it("returns null at 2027-01-08T06:00:00.000Z (Jan 8 12:00:00 AM CT)", () => {
    expect(getHolidayPhase(new Date("2027-01-08T06:00:00.000Z"))).toBeNull();
  });

  it("returns null for a far future date", () => {
    expect(getHolidayPhase(new Date("2028-06-15T12:00:00.000Z"))).toBeNull();
  });

  it("never includes promotional discount wording in holiday copy", () => {
    for (const line of [HOLIDAY_CHRISTMAS_LINE, HOLIDAY_NEW_YEAR_LINE]) {
      expect(line).not.toContain("%");
      expect(line.toLowerCase()).not.toContain("off");
      expect(line.toLowerCase()).not.toContain("discount");
    }
  });
});

describe("getNextHolidayBoundaryMs", () => {
  it("returns New Year start during christmas phase", () => {
    expect(getNextHolidayBoundaryMs(new Date("2026-12-15T18:00:00.000Z"))).toBe(
      HOLIDAY_NEW_YEAR_START_MS
    );
    expect(getNextHolidayBoundaryMs(new Date("2027-01-01T05:59:59.999Z"))).toBe(
      HOLIDAY_NEW_YEAR_START_MS
    );
  });

  it("returns accents end during newYearAccents phase", () => {
    expect(getNextHolidayBoundaryMs(new Date("2027-01-01T06:00:00.000Z"))).toBe(
      HOLIDAY_ACCENTS_END_MS
    );
    expect(getNextHolidayBoundaryMs(new Date("2027-01-03T05:59:59.999Z"))).toBe(
      HOLIDAY_ACCENTS_END_MS
    );
  });

  it("returns season end during newYear phase", () => {
    expect(getNextHolidayBoundaryMs(new Date("2027-01-03T06:00:00.000Z"))).toBe(
      HOLIDAY_SEASON_END_MS
    );
    expect(getNextHolidayBoundaryMs(new Date("2027-01-08T05:59:59.999Z"))).toBe(
      HOLIDAY_SEASON_END_MS
    );
  });

  it("returns null at and after the final boundary", () => {
    expect(getNextHolidayBoundaryMs(new Date("2027-01-08T06:00:00.000Z"))).toBeNull();
    expect(getNextHolidayBoundaryMs(new Date("2028-06-15T12:00:00.000Z"))).toBeNull();
  });
});
