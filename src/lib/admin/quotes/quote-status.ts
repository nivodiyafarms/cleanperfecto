/**
 * Derived admin status for a quote request. Derived only from existing
 * records — never stored, never based on an expiry period.
 *
 *  - Booked:     a linked booking_order reached a booked state
 *                (pending_confirmation, confirmed, payment_completed), or the
 *                quote's own workflow status is 'booked'.
 *  - Not booked: the quote was explicitly closed (status 'closed' or 'spam'),
 *                or every linked booking was cancelled and none is booked.
 *  - Quoted:     submitted and still awaiting booking (includes bookings that
 *                were only started — draft / awaiting payment — and never
 *                completed).
 */
export type AdminQuoteStatus = "Quoted" | "Booked" | "Not booked";

export const BOOKED_BOOKING_STATUSES: ReadonlySet<string> = new Set(["pending_confirmation", "confirmed", "payment_completed"]);
export const CLOSED_QUOTE_STATUSES: ReadonlySet<string> = new Set(["closed", "spam"]);

export interface QuoteStatusInput {
  quoteStatus: string | null | undefined;
  bookingStatuses: readonly string[];
}

export function deriveQuoteStatus({ quoteStatus, bookingStatuses }: QuoteStatusInput): AdminQuoteStatus {
  if (bookingStatuses.some((status) => BOOKED_BOOKING_STATUSES.has(status)) || quoteStatus === "booked") {
    return "Booked";
  }
  if (quoteStatus && CLOSED_QUOTE_STATUSES.has(quoteStatus)) {
    return "Not booked";
  }
  if (bookingStatuses.length > 0 && bookingStatuses.every((status) => status === "cancelled")) {
    return "Not booked";
  }
  return "Quoted";
}

export const ADMIN_QUOTES_PAGE_SIZE = 20;

/** Escapes a search term for safe use inside a PostgREST ilike pattern / or() filter. */
export function sanitizeQuoteSearch(raw: string | null | undefined): string {
  return (raw ?? "")
    .replace(/[,()%*\\"']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function parsePage(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? Math.min(parsed, 10_000) : 1;
}
