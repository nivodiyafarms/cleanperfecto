const REVIEW_DISPLAY_TIMEZONE = "America/Chicago";

// Created once and reused. The locale and time zone are fixed, so the server
// (UTC on Vercel) and every visitor's browser format the same calendar day.
const reviewDateFormatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  timeZone: REVIEW_DISPLAY_TIMEZONE,
});

// ISO 8601 date-time with no offset ("2026-10-15T03:30:00") would be read in
// the runtime's own time zone, which differs between server and browser.
const ISO_DATE_TIME_WITHOUT_ZONE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;

/**
 * Public Google review date, e.g. "Oct 14, 2026", always in Central Time.
 * Returns an empty string for missing or invalid timestamps so a bad value
 * never breaks the page (and never differs between server and browser).
 */
export function formatGoogleReviewDate(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  const normalized = ISO_DATE_TIME_WITHOUT_ZONE.test(trimmed) ? `${trimmed.replace(" ", "T")}Z` : trimmed;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return "";
  return reviewDateFormatter.format(date);
}
