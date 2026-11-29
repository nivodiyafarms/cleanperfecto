import type { CalculationInput } from "@/lib/pricing/types";

/**
 * Revive the quote's frozen offer clock from pricing_snapshot.input.asOf.
 * jsonb round-trips Dates as ISO strings, so callers must coerce before
 * passing into calculateEstimate / getActiveFirstCleaningOffer.
 *
 * Booking must use this frozen instant (quote issue time) — never
 * `new Date()` — so a November 25% quote keeps 25% if booked in December,
 * a December quote gets 20%, and a January quote gets no first-cleaning offer.
 */
export function resolveQuoteOfferAsOf(baseInput: CalculationInput): Date {
  const raw = baseInput.asOf as Date | string;
  if (raw instanceof Date) {
    return raw;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("quote pricing_snapshot.input.asOf is missing or invalid");
  }
  return parsed;
}
