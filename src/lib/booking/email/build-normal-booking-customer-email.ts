import { escapeHtml } from "@/lib/instant-quote/email/html-safety";
import { formatSavedFirstCleaningDiscountLine } from "@/lib/offers/first-cleaning-offer";
import { formatRequestedStartTime } from "../format-start-time";
import { getFrequencyLabel } from "@/lib/quote/frequency";
import type { BookingEmailDetails } from "./booking-email-details";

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

  const offer = savedOfferLines(details);

  const textLines = [
    `Hi ${customerName},`,
    "",
    "Thanks for booking with CleanPerfecto! Here's what we have on file:",
    "",
    `Cleaning: ${getFrequencyLabel(bookingOrder.frequency)} ${bookingOrder.cleaningType} cleaning`,
    `Requested date: ${bookingOrder.requestedDate ?? "Not provided"}`,
    `Requested time: ${timeWindowLabel}`,
    `Booking price on file: ${formatMoney(bookingOrder.calculatedTotal)}`,
    "",
    ...offer.text,
    "Your payment method has been securely saved with Stripe. Your card has NOT been charged today.",
    "",
    "Our team will follow up to confirm availability for your requested date and time.",
  ];
  const text = textLines.join("\n");

  const html = [
    `<p>Hi ${escapeHtml(customerName)},</p>`,
    "<p>Thanks for booking with CleanPerfecto! Here's what we have on file:</p>",
    "<ul>",
    `<li><strong>Cleaning:</strong> ${escapeHtml(getFrequencyLabel(bookingOrder.frequency))} ${escapeHtml(bookingOrder.cleaningType)} cleaning</li>`,
    `<li><strong>Requested date:</strong> ${escapeHtml(bookingOrder.requestedDate ?? "Not provided")}</li>`,
    `<li><strong>Requested time:</strong> ${escapeHtml(timeWindowLabel)}</li>`,
    `<li><strong>Booking price on file:</strong> ${escapeHtml(formatMoney(bookingOrder.calculatedTotal))}</li>`,
    "</ul>",
    ...offer.html,
    "<p>Your payment method has been securely saved with Stripe. <strong>Your card has NOT been charged today.</strong></p>",
    "<p>Our team will follow up to confirm availability for your requested date and time.</p>",
  ].join("");

  return { subject, text, html };
}

function formatMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}
