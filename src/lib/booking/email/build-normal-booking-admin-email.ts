import { escapeHtml, sanitizeForEmailHeader } from "@/lib/instant-quote/email/html-safety";
import { formatRequestedStartTime } from "../format-start-time";
import { getFrequencyLabel } from "@/lib/quote/frequency";
import type { BookingEmailDetails } from "./booking-email-details";
import { extrasLinesFromSnapshot, formatExtraLines } from "@/lib/quote/extras-lines";
import {
  formatAdminCompleteMoveLevelLine,
  formatCleaningServiceLabel,
  moveLevelFromSnapshot,
} from "@/lib/quote/move-service-label";

/** Legacy fallback for booking_orders rows created before the specific start-time picker (requestedTimeWindow) — see format-start-time.ts. */
const TIME_WINDOW_LABELS: Record<string, string> = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };

/**
 * Admin notification for a normal booking whose payment method has been
 * verified as secured (never fired on bare checkout.session.completed —
 * see webhook/process-stripe-webhook-event.ts). Explicitly never says
 * "paid" — a normal booking is not charged in this milestone.
 */
export function buildNormalBookingAdminEmail(details: BookingEmailDetails) {
  const { bookingOrder, customerName, customerEmail, customerPhone } = details;
  const subject = `Booking request received — ${sanitizeForEmailHeader(customerName)} — pending confirmation`;

  const addressLine =
    [bookingOrder.serviceAddressLine1, bookingOrder.serviceAddressLine2].filter(Boolean).join(" ") ||
    "Not provided";
  const timeWindowLabel =
    formatRequestedStartTime(bookingOrder.requestedStartTime) ??
    (bookingOrder.requestedTimeWindow ? TIME_WINDOW_LABELS[bookingOrder.requestedTimeWindow] : "Not provided");

  // Final booked selection, itemized from the booking's own saved snapshot.
  // Complete move level is a service level — not listed under extras.
  const moveLevel = moveLevelFromSnapshot(bookingOrder.pricingSnapshot);
  const isAgreedQuote =
    bookingOrder.pricingSnapshot != null &&
    (bookingOrder.pricingSnapshot as Record<string, unknown>).agreedQuote != null;
  const cleaningLabel = formatCleaningServiceLabel({
    cleaningType: bookingOrder.cleaningType,
    moveDirection: moveLevel.moveDirection,
    movePackageLevel: moveLevel.movePackageLevel,
  });
  const extrasLines = formatExtraLines(extrasLinesFromSnapshot(bookingOrder.pricingSnapshot));

  const textLines = [
    subject,
    "",
    `Booking order ID: ${bookingOrder.id}`,
    `Quote ID: ${bookingOrder.quoteRequestId}`,
    "",
    "--- Customer ---",
    `Name: ${customerName}`,
    `Phone: ${customerPhone ?? "Not provided"}`,
    `Email: ${customerEmail ?? "Not provided"}`,
    "",
    "--- Booking ---",
    `Cleaning type: ${cleaningLabel}`,
    `Frequency: ${getFrequencyLabel(bookingOrder.frequency)}`,
    `Service address: ${addressLine}`,
    `Requested date: ${bookingOrder.requestedDate ?? "Not provided"}`,
    `Requested time: ${timeWindowLabel}`,
    `Booking price on file: $${bookingOrder.calculatedTotal.toFixed(2)}`,
    ...(moveLevel.movePackageLevel === "complete"
      ? [
          formatAdminCompleteMoveLevelLine({
            moveDirection: moveLevel.moveDirection,
            upgradeAmount: moveLevel.moveCompleteUpgrade,
            includedInAgreedPrice: isAgreedQuote,
          }),
        ]
      : []),
    "",
    "--- Optional extras (as booked) ---",
    ...extrasLines,
    "",
    "--- Payment ---",
    "Payment: Pay after service",
    `Card on file: ${details.cardOnFile ? "Yes" : "No"}`,
    "No charge has been collected.",
    "Status: Awaiting confirmation",
  ];
  const text = textLines.join("\n");

  const html = [
    `<h2>${escapeHtml(subject)}</h2>`,
    `<p><strong>Booking order ID:</strong> ${escapeHtml(bookingOrder.id)}</p>`,
    `<p><strong>Quote ID:</strong> ${escapeHtml(bookingOrder.quoteRequestId)}</p>`,
    "<h3>Customer</h3>",
    "<ul>",
    `<li><strong>Name:</strong> ${escapeHtml(customerName)}</li>`,
    `<li><strong>Phone:</strong> ${escapeHtml(customerPhone ?? "Not provided")}</li>`,
    `<li><strong>Email:</strong> ${escapeHtml(customerEmail ?? "Not provided")}</li>`,
    "</ul>",
    "<h3>Booking</h3>",
    "<ul>",
    `<li><strong>Cleaning type:</strong> ${escapeHtml(cleaningLabel)}</li>`,
    `<li><strong>Frequency:</strong> ${escapeHtml(getFrequencyLabel(bookingOrder.frequency))}</li>`,
    `<li><strong>Service address:</strong> ${escapeHtml(addressLine)}</li>`,
    `<li><strong>Requested date:</strong> ${escapeHtml(bookingOrder.requestedDate ?? "Not provided")}</li>`,
    `<li><strong>Requested time:</strong> ${escapeHtml(timeWindowLabel)}</li>`,
    `<li><strong>Booking price on file:</strong> $${bookingOrder.calculatedTotal.toFixed(2)}</li>`,
    ...(moveLevel.movePackageLevel === "complete"
      ? [
          `<li><strong>${escapeHtml(
            formatAdminCompleteMoveLevelLine({
              moveDirection: moveLevel.moveDirection,
              upgradeAmount: moveLevel.moveCompleteUpgrade,
              includedInAgreedPrice: isAgreedQuote,
            })
          )}</strong></li>`,
        ]
      : []),
    "</ul>",
    "<h3>Optional extras (as booked)</h3>",
    `<ul>${extrasLines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`,
    "<h3>Payment</h3>",
    "<p>Payment: Pay after service</p>",
    `<p>Card on file: ${details.cardOnFile ? "Yes" : "No"}</p>`,
    "<p>No charge has been collected.</p>",
    "<p><strong>Status:</strong> Awaiting confirmation</p>",
  ].join("");

  return { subject, text, html };
}
