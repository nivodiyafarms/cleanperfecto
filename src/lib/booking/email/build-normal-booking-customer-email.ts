import { escapeHtml } from "@/lib/instant-quote/email/html-safety";
import { formatSavedFirstCleaningDiscountLine } from "@/lib/offers/first-cleaning-offer";
import type { QuantifiedAddOnResult } from "@/lib/pricing/types";
import { formatRequestedStartTime } from "../format-start-time";
import { getFrequencyLabel } from "@/lib/quote/frequency";
import { isPayAfterServiceBooking } from "../cancellation-policy";
import type { BookingEmailDetails } from "./booking-email-details";
import {
  extrasLinesFromSnapshot,
  formatCustomerIncludedLines,
  formatCustomerSeparateQuoteLines,
  partitionCustomerExtraLines,
} from "@/lib/quote/extras-lines";
import { formatCleaningServiceLabel, moveLevelFromSnapshot } from "@/lib/quote/move-service-label";

const INCLUDED_IN_TOTAL_NOTE = "All items listed above are already included in your total.";

function formatMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

function savedOfferLines(details: BookingEmailDetails): { text: string[]; html: string[] } {
  const result = details.bookingOrder.pricingSnapshot?.result;
  if (!result || result.discountProgram !== "first_cleaning") {
    return { text: [], html: [] };
  }
  const percent = result.activeFirstCleaningOfferPercent;
  const amount = result.firstCleaningDiscount;
  if (typeof percent !== "number" || typeof amount !== "number") {
    return { text: [], html: [] };
  }
  const line = formatSavedFirstCleaningDiscountLine(percent, amount);
  return { text: [line, ""], html: [`<p>${escapeHtml(line)}</p>`] };
}

/** Saved quantified extras (sofa seats, windows) from the booking pricing snapshot — never re-priced. */
export function quantifiedAddOnLinesFromSnapshot(
  quantified: QuantifiedAddOnResult[] | undefined
): string[] {
  if (!quantified || quantified.length === 0) return [];
  return quantified.map((entry) => {
    const unit =
      entry.id === "sofa_cleaning" ? (entry.quantity === 1 ? "seat" : "seats") : entry.quantity === 1 ? "unit" : "units";
    return `${entry.label}: ${entry.quantity} ${unit} — ${formatMoney(entry.amount)}`;
  });
}

/** Legacy fallback for booking_orders rows created before the specific start-time picker (requestedTimeWindow) — see format-start-time.ts. */
const TIME_WINDOW_LABELS: Record<string, string> = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };

/**
 * Customer confirmation for a normal booking. Must never say "paid" —
 * only a payment method was securely saved; no charge has been collected,
 * and the booking is pending CleanPerfecto's confirmation, not a
 * guaranteed appointment.
 */
export function buildNormalBookingCustomerEmail(details: BookingEmailDetails) {
  const { bookingOrder, customerName } = details;
  const subject = "Your CleanPerfecto booking request has been received";
  const timeWindowLabel =
    formatRequestedStartTime(bookingOrder.requestedStartTime) ??
    (bookingOrder.requestedTimeWindow ? TIME_WINDOW_LABELS[bookingOrder.requestedTimeWindow] : "your preferred time");

  const payAfterService = isPayAfterServiceBooking(bookingOrder.paymentAuthorizationTextSnapshot);
  const offer = savedOfferLines(details);
  const moveLevel = moveLevelFromSnapshot(bookingOrder.pricingSnapshot);
  const cleaningLabel = `${getFrequencyLabel(bookingOrder.frequency)} ${formatCleaningServiceLabel({
    cleaningType: bookingOrder.cleaningType,
    moveDirection: moveLevel.moveDirection,
    movePackageLevel: moveLevel.movePackageLevel,
  })}`;
  // Final booked selection from the booking's saved snapshot.
  // Priced extras already inside calculatedTotal → "Included in your price".
  // Complete move level is on the Cleaning service line — not an extra.
  const { includedInPrice, separateQuote } = partitionCustomerExtraLines(
    extrasLinesFromSnapshot(bookingOrder.pricingSnapshot)
  );
  const includedLines = formatCustomerIncludedLines(includedInPrice);
  const separateLines = formatCustomerSeparateQuoteLines(separateQuote);

  const extrasTextBlocks: string[] = [];
  if (includedLines.length > 0) {
    extrasTextBlocks.push(
      "Included in your price:",
      ...includedLines.map((line) => `- ${line}`),
      "",
      INCLUDED_IN_TOTAL_NOTE,
      ""
    );
  }
  if (separateLines.length > 0) {
    extrasTextBlocks.push(
      "Additional services requiring a separate quote:",
      ...separateLines.map((line) => `- ${line}`),
      ""
    );
  } else if (includedLines.length === 0) {
    extrasTextBlocks.push("Optional extras:", "- None", "");
  }

  const extrasHtmlBlocks: string[] = [];
  if (includedLines.length > 0) {
    extrasHtmlBlocks.push(
      "<p><strong>Included in your price:</strong></p>",
      `<ul>${includedLines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`,
      `<p>${escapeHtml(INCLUDED_IN_TOTAL_NOTE)}</p>`
    );
  }
  if (separateLines.length > 0) {
    extrasHtmlBlocks.push(
      "<p><strong>Additional services requiring a separate quote:</strong></p>",
      `<ul>${separateLines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`
    );
  } else if (includedLines.length === 0) {
    extrasHtmlBlocks.push(
      "<p><strong>Optional extras:</strong></p>",
      "<ul><li>None</li></ul>"
    );
  }

  const textLines = [
    `Hi ${customerName},`,
    "",
    "Thanks for booking with CleanPerfecto! Here's what we have on file:",
    "",
    `Cleaning: ${cleaningLabel}`,
    `Requested date: ${bookingOrder.requestedDate ?? "Not provided"}`,
    `Requested time: ${timeWindowLabel}`,
    `Booking price on file: ${formatMoney(bookingOrder.calculatedTotal)}`,
    "",
    ...extrasTextBlocks,
    ...offer.text,
    ...(payAfterService
      ? [
          "We've received your booking request!",
          "No payment is required today. We'll confirm your appointment and send your final total after your cleaning.",
        ]
      : ["Your payment method has been securely saved with Stripe. Your card has NOT been charged today."]),
    "",
    "Our team will follow up to confirm availability for your requested date and time.",
  ];
  const text = textLines.join("\n");

  const html = [
    `<p>Hi ${escapeHtml(customerName)},</p>`,
    "<p>Thanks for booking with CleanPerfecto! Here's what we have on file:</p>",
    "<ul>",
    `<li><strong>Cleaning:</strong> ${escapeHtml(cleaningLabel)}</li>`,
    `<li><strong>Requested date:</strong> ${escapeHtml(bookingOrder.requestedDate ?? "Not provided")}</li>`,
    `<li><strong>Requested time:</strong> ${escapeHtml(timeWindowLabel)}</li>`,
    `<li><strong>Booking price on file:</strong> ${escapeHtml(formatMoney(bookingOrder.calculatedTotal))}</li>`,
    "</ul>",
    ...extrasHtmlBlocks,
    ...offer.html,
    ...(payAfterService
      ? [
          "<p><strong>We&#39;ve received your booking request!</strong></p>",
          "<p>No payment is required today. We&#39;ll confirm your appointment and send your final total after your cleaning.</p>",
        ]
      : ["<p>Your payment method has been securely saved with Stripe. <strong>Your card has NOT been charged today.</strong></p>"]),
    "<p>Our team will follow up to confirm availability for your requested date and time.</p>",
  ].join("");

  return { subject, text, html };
}
