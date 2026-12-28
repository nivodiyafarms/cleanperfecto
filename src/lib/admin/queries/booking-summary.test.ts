import { describe, expect, it } from "vitest";
import {
  getCleaningTypeLabel,
  getFrequencyLabel,
  getPropertyTypeLabel,
  getConditionLabel,
  getSizeTierLabel,
  classifyBookingType,
  type BookingTypeKind,
} from "./booking-summary";

describe("getCleaningTypeLabel", () => {
  it("returns 'Standard Cleaning' for 'standard'", () => {
    expect(getCleaningTypeLabel("standard")).toBe("Standard Cleaning");
  });

  it("returns 'Deep Cleaning' for 'deep'", () => {
    expect(getCleaningTypeLabel("deep")).toBe("Deep Cleaning");
  });

  it("returns 'Move-In/Move-Out Cleaning' for 'move'", () => {
    expect(getCleaningTypeLabel("move")).toBe("Move-In/Move-Out Cleaning");
  });

  it("returns 'Recurring Cleaning' for 'recurring'", () => {
    expect(getCleaningTypeLabel("recurring")).toBe("Recurring Cleaning");
  });

  it("returns raw value for unknown cleaning types", () => {
    expect(getCleaningTypeLabel("unknown_type")).toBe("unknown_type");
  });

  it("returns '—' for null", () => {
    expect(getCleaningTypeLabel(null)).toBe("—");
  });
});

describe("getFrequencyLabel", () => {
  it("returns 'One-time' for 'one_time'", () => {
    expect(getFrequencyLabel("one_time")).toBe("One-time");
  });

  it("returns 'Weekly' for 'weekly'", () => {
    expect(getFrequencyLabel("weekly")).toBe("Weekly");
  });

  it("returns 'Every 2 weeks' for 'biweekly'", () => {
    expect(getFrequencyLabel("biweekly")).toBe("Every 2 weeks");
  });

  it("returns 'Every 4 weeks' for 'every_4_weeks'", () => {
    expect(getFrequencyLabel("every_4_weeks")).toBe("Every 4 weeks");
  });

  it("returns raw value for unknown frequencies", () => {
    expect(getFrequencyLabel("monthly")).toBe("monthly");
  });

  it("returns '—' for null", () => {
    expect(getFrequencyLabel(null)).toBe("—");
  });
});

describe("getPropertyTypeLabel", () => {
  it("returns 'Home' for 'home'", () => {
    expect(getPropertyTypeLabel("home")).toBe("Home");
  });

  it("returns 'Apartment' for 'apartment'", () => {
    expect(getPropertyTypeLabel("apartment")).toBe("Apartment");
  });

  it("returns 'Airbnb' for 'airbnb'", () => {
    expect(getPropertyTypeLabel("airbnb")).toBe("Airbnb");
  });

  it("returns 'Commercial' for 'commercial'", () => {
    expect(getPropertyTypeLabel("commercial")).toBe("Commercial");
  });

  it("returns raw value for unknown property types", () => {
    expect(getPropertyTypeLabel("office")).toBe("office");
  });

  it("returns '—' for null", () => {
    expect(getPropertyTypeLabel(null)).toBe("—");
  });

  it("returns '—' for undefined", () => {
    expect(getPropertyTypeLabel(undefined)).toBe("—");
  });
});

describe("getConditionLabel", () => {
  it("returns 'Light' for 'light'", () => {
    expect(getConditionLabel("light")).toBe("Light");
  });

  it("returns 'Moderate' for 'moderate'", () => {
    expect(getConditionLabel("moderate")).toBe("Moderate");
  });

  it("returns 'Heavy' for 'heavy'", () => {
    expect(getConditionLabel("heavy")).toBe("Heavy");
  });

  it("returns 'Extensive' for 'extensive'", () => {
    expect(getConditionLabel("extensive")).toBe("Extensive");
  });

  it("returns raw value for unknown conditions", () => {
    expect(getConditionLabel("unknown")).toBe("unknown");
  });

  it("returns '—' for null", () => {
    expect(getConditionLabel(null)).toBe("—");
  });

  it("returns '—' for undefined", () => {
    expect(getConditionLabel(undefined)).toBe("—");
  });
});

describe("getSizeTierLabel", () => {
  it("returns 'Studio / 1 Bath' for 'studio_1ba'", () => {
    expect(getSizeTierLabel("studio_1ba")).toBe("Studio / 1 Bath");
  });

  it("returns '1 Bedroom / 1 Bath' for '1br_1ba'", () => {
    expect(getSizeTierLabel("1br_1ba")).toBe("1 Bedroom / 1 Bath");
  });

  it("returns '2 Bedroom / 2 Bath' for '2br_2ba'", () => {
    expect(getSizeTierLabel("2br_2ba")).toBe("2 Bedroom / 2 Bath");
  });

  it("returns '3 Bedroom / 2 Bath' for '3br_2ba'", () => {
    expect(getSizeTierLabel("3br_2ba")).toBe("3 Bedroom / 2 Bath");
  });

  it("returns '4+ Bedrooms' for '4br_plus'", () => {
    expect(getSizeTierLabel("4br_plus")).toBe("4+ Bedrooms");
  });

  it("returns raw value for unknown size tiers", () => {
    expect(getSizeTierLabel("5br_3ba")).toBe("5br_3ba");
  });

  it("returns '—' for null", () => {
    expect(getSizeTierLabel(null)).toBe("—");
  });

  it("returns '—' for undefined", () => {
    expect(getSizeTierLabel(undefined)).toBe("—");
  });
});

describe("classifyBookingType", () => {
  describe("normal request with undefined prepaid and recurring IDs", () => {
    it("classifies as one_time when all IDs are undefined", () => {
      const result = classifyBookingType({
        bookingType: "one_time",
        frequency: "one_time",
        prepaidPackageId: undefined,
        recurringScheduleId: undefined,
        isAgreedQuote: false,
      });
      expect(result).toBe("one_time");
    });

    it("classifies as one_time when IDs are null (not prepaid or recurring)", () => {
      const result = classifyBookingType({
        bookingType: "one_time",
        frequency: "one_time",
        prepaidPackageId: null,
        recurringScheduleId: null,
        isAgreedQuote: false,
      });
      expect(result).toBe("one_time");
    });

    it("classifies as one_time when IDs are empty strings", () => {
      const result = classifyBookingType({
        bookingType: null,
        frequency: null,
        prepaidPackageId: "",
        recurringScheduleId: "",
        isAgreedQuote: false,
      });
      expect(result).toBe("one_time");
    });
  });

  describe("prepaid package detection", () => {
    it("classifies as prepaid_package when bookingType is 'prepaid_package'", () => {
      const result = classifyBookingType({
        bookingType: "prepaid_package",
        frequency: "weekly",
        prepaidPackageId: null,
        recurringScheduleId: null,
        isAgreedQuote: false,
      });
      expect(result).toBe("prepaid_package");
    });

    it("classifies as prepaid_package when prepaidPackageId is present", () => {
      const result = classifyBookingType({
        bookingType: null,
        frequency: "weekly",
        prepaidPackageId: "pkg-123",
        recurringScheduleId: null,
        isAgreedQuote: false,
      });
      expect(result).toBe("prepaid_package");
    });

    it("prepaid takes priority over recurring", () => {
      const result = classifyBookingType({
        bookingType: "prepaid_package",
        frequency: "weekly",
        prepaidPackageId: "pkg-123",
        recurringScheduleId: "sched-456",
        isAgreedQuote: false,
      });
      expect(result).toBe("prepaid_package");
    });
  });

  describe("agreed quote detection", () => {
    it("classifies as agreed_quote when isAgreedQuote is true", () => {
      const result = classifyBookingType({
        bookingType: null,
        frequency: "one_time",
        prepaidPackageId: null,
        recurringScheduleId: null,
        isAgreedQuote: true,
      });
      expect(result).toBe("agreed_quote");
    });

    it("prepaid takes priority over agreed_quote", () => {
      const result = classifyBookingType({
        bookingType: "prepaid_package",
        frequency: "weekly",
        prepaidPackageId: "pkg-123",
        recurringScheduleId: null,
        isAgreedQuote: true,
      });
      expect(result).toBe("prepaid_package");
    });
  });

  describe("recurring detection", () => {
    it("classifies as recurring when recurringScheduleId is present", () => {
      const result = classifyBookingType({
        bookingType: null,
        frequency: "weekly",
        prepaidPackageId: null,
        recurringScheduleId: "sched-123",
        isAgreedQuote: false,
      });
      expect(result).toBe("recurring");
    });

    it("classifies as recurring when frequency is not one_time", () => {
      const result = classifyBookingType({
        bookingType: null,
        frequency: "biweekly",
        prepaidPackageId: null,
        recurringScheduleId: null,
        isAgreedQuote: false,
      });
      expect(result).toBe("recurring");
    });

    it("classifies as recurring with weekly frequency", () => {
      const result = classifyBookingType({
        bookingType: null,
        frequency: "weekly",
        prepaidPackageId: null,
        recurringScheduleId: null,
        isAgreedQuote: false,
      });
      expect(result).toBe("recurring");
    });
  });

  describe("one-time detection", () => {
    it("classifies as one_time with explicit one_time frequency", () => {
      const result = classifyBookingType({
        bookingType: null,
        frequency: "one_time",
        prepaidPackageId: null,
        recurringScheduleId: null,
        isAgreedQuote: false,
      });
      expect(result).toBe("one_time");
    });

    it("classifies as one_time with null frequency and present bookingType", () => {
      const result = classifyBookingType({
        bookingType: "standard_booking",
        frequency: null,
        prepaidPackageId: null,
        recurringScheduleId: null,
        isAgreedQuote: false,
      });
      expect(result).toBe("one_time");
    });
  });

  describe("regression: does not incorrectly classify normal bookings", () => {
    it("does not classify a standard booking as prepaid when prepaidPackageId is null", () => {
      const result = classifyBookingType({
        bookingType: "one_time",
        frequency: "one_time",
        prepaidPackageId: null,
        recurringScheduleId: null,
        isAgreedQuote: false,
      });
      expect(result).not.toBe("prepaid_package");
      expect(result).toBe("one_time");
    });

    it("does not classify a standard booking as recurring when recurringScheduleId is null", () => {
      const result = classifyBookingType({
        bookingType: "one_time",
        frequency: "one_time",
        prepaidPackageId: null,
        recurringScheduleId: null,
        isAgreedQuote: false,
      });
      expect(result).not.toBe("recurring");
      expect(result).toBe("one_time");
    });

    it("handles undefined vs null correctly (both should be treated as absent)", () => {
      const withUndefined = classifyBookingType({
        bookingType: "one_time",
        frequency: "one_time",
        prepaidPackageId: undefined,
        recurringScheduleId: undefined,
        isAgreedQuote: false,
      });

      const withNull = classifyBookingType({
        bookingType: "one_time",
        frequency: "one_time",
        prepaidPackageId: null,
        recurringScheduleId: null,
        isAgreedQuote: false,
      });

      expect(withUndefined).toBe(withNull);
      expect(withUndefined).toBe("one_time");
    });
  });
});

describe("BookingTypeKind type coverage", () => {
  it("supports all expected booking type kinds", () => {
    const kinds: BookingTypeKind[] = ["one_time", "recurring", "prepaid_package", "agreed_quote", "unknown"];
    expect(kinds).toHaveLength(5);
  });
});
