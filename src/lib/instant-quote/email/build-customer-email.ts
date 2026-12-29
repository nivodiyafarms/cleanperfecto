import {
  DECEMBER_BOOKING_DEADLINE_COPY,
  formatSavedFirstCleaningDiscountLine,
} from "@/lib/offers/first-cleaning-offer";
import { SITE_CONTACT } from "@/lib/site-contact";
import { getInstantQuoteFrequencyLabel, getInstantQuotePropertyTypeLabel } from "./labels";
import { escapeHtml } from "./html-safety";
import {
  formatCustomerIncludedLines,
  formatCustomerSeparateQuoteLines,
  partitionCustomerExtraLines,
  type ExtraLine,
} from "@/lib/quote/extras-lines";
import { formatCleaningServiceLabel } from "@/lib/quote/move-service-label";

const INCLUDED_IN_TOTAL_NOTE = "All items listed above are already included in your total.";

type CustomerExtrasOptions = {
  /**
   * When false (manual-review / no displayed total), use "Requested add-ons"
   * and never claim items are included in a price.
   */
  hasDisplayedTotal: boolean;
};

/**
 * Customer-facing extras:
 * - With a displayed total: priced extras → "Included in your price"
 *   (Complete Move package: label only; other priced extras keep amount/qty)
 * - Without a displayed total: same items → "Requested add-ons" (no included claim)
 * - Custom-quote / unpriced items → "Additional services requiring a separate quote"
 */
function extrasText(extras: ExtraLine[] | undefined, options: CustomerExtrasOptions): string[] {
  // undefined = section omitted (legacy/manual paths). [] = explicitly none.
  if (!extras) return [];
  const { includedInPrice, separateQuote } = partitionCustomerExtraLines(extras);
  const pricedHeading = options.hasDisplayedTotal ? "Included in your price:" : "Requested add-ons:";
  const lines: string[] = [];
  if (includedInPrice.length > 0) {
    lines.push(pricedHeading, ...formatCustomerIncludedLines(includedInPrice).map((line) => `- ${line}`), "");
    if (options.hasDisplayedTotal) {
      lines.push(INCLUDED_IN_TOTAL_NOTE, "");
    }
  }
  if (separateQuote.length > 0) {
    lines.push(
      "Additional services requiring a separate quote:",
      ...formatCustomerSeparateQuoteLines(separateQuote).map((line) => `- ${line}`),
      ""
    );
  } else if (includedInPrice.length === 0) {
    lines.push("Optional extras:", "- None", "");
  }
  return lines;
}

function extrasHtml(extras: ExtraLine[] | undefined, options: CustomerExtrasOptions): string[] {
  if (!extras) return [];
  const { includedInPrice, separateQuote } = partitionCustomerExtraLines(extras);
  const pricedHeading = options.hasDisplayedTotal ? "Included in your price:" : "Requested add-ons:";
  const blocks: string[] = [];
  if (includedInPrice.length > 0) {
    blocks.push(
      `<p><strong>${escapeHtml(pricedHeading.replace(/:$/, ""))}:</strong></p>`,
      "<ul>",
      ...formatCustomerIncludedLines(includedInPrice).map((line) => `<li>${escapeHtml(line)}</li>`),
      "</ul>"
    );
    if (options.hasDisplayedTotal) {
      blocks.push(`<p>${escapeHtml(INCLUDED_IN_TOTAL_NOTE)}</p>`);
    }
  }
  if (separateQuote.length > 0) {
    blocks.push(
      "<p><strong>Additional services requiring a separate quote:</strong></p>",
      "<ul>",
      ...formatCustomerSeparateQuoteLines(separateQuote).map((line) => `<li>${escapeHtml(line)}</li>`),
      "</ul>"
    );
  } else if (includedInPrice.length === 0) {
    blocks.push("<p><strong>Optional extras:</strong></p>", "<ul>", "<li>None</li>", "</ul>");
  }
  return blocks;
}
import type { InstantQuoteEmailDetails } from "./build-email-details";

function firstName(name: string): string {
  const trimmed = name.trim();
  const first = trimmed.split(/\s+/)[0];
  return first && first.length > 0 ? first : trimmed;
}

function formatMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

function buildServiceSummaryLines(details: InstantQuoteEmailDetails): string[] {
  const roomDetails = [`${details.rooms.bedrooms} bedroom${details.rooms.bedrooms === 1 ? "" : "s"}`];
  roomDetails.push(`${details.rooms.fullBathrooms} full bathroom${details.rooms.fullBathrooms === 1 ? "" : "s"}`);
  if (details.rooms.halfBathrooms > 0) {
    roomDetails.push(`${details.rooms.halfBathrooms} half bathroom${details.rooms.halfBathrooms === 1 ? "" : "s"}`);
  }
  if (details.squareFeet !== null) {
    roomDetails.push(`approx. ${details.squareFeet} sq. ft.`);
  }

  const lines = [
    `Property: ${getInstantQuotePropertyTypeLabel(details.propertyType)}`,
    `Cleaning: ${formatCleaningServiceLabel({
      cleaningType: details.cleaningType,
      moveDirection: details.moveDirection,
      movePackageLevel: details.movePackageLevel,
    })}`,
    `Home details: ${roomDetails.join(", ")}`,
    `Frequency: ${getInstantQuoteFrequencyLabel(details.frequency)}`,
  ];
  if (details.preferredDate) {
    lines.push(`Preferred date: ${details.preferredDate}`);
  }
  return lines;
}

const STARTING_AT_LINE =
  "This is a starting-at estimate. Final pricing may be confirmed if the condition or selected starting-at services require additional review.";
const NO_PAYMENT_YET_LINE = "Our team will follow up to confirm final details before any payment is collected.";

function firstCleaningOfferLines(details: InstantQuoteEmailDetails): string[] {
  if (!details.firstCleaningOfferApplied) return [];
  const lines: string[] = [];
  if (details.firstCleaningOfferPercent != null && details.firstCleaningDiscountAmount != null) {
    lines.push(
      formatSavedFirstCleaningDiscountLine(details.firstCleaningOfferPercent, details.firstCleaningDiscountAmount)
    );
  } else {
    lines.push("Your eligible first-cleaning special has been included in this estimate.");
  }
  if (details.firstCleaningOfferPercent === 20) {
    lines.push(DECEMBER_BOOKING_DEADLINE_COPY);
  }
  lines.push("");
  return lines;
}

function firstCleaningOfferHtml(details: InstantQuoteEmailDetails): string[] {
  if (!details.firstCleaningOfferApplied) return [];
  const blocks: string[] = [];
  if (details.firstCleaningOfferPercent != null && details.firstCleaningDiscountAmount != null) {
    blocks.push(
      `<p>${escapeHtml(formatSavedFirstCleaningDiscountLine(details.firstCleaningOfferPercent, details.firstCleaningDiscountAmount))}</p>`
    );
  } else {
    blocks.push("<p>Your eligible first-cleaning special has been included in this estimate.</p>");
  }
  if (details.firstCleaningOfferPercent === 20) {
    blocks.push(`<p>${escapeHtml(DECEMBER_BOOKING_DEADLINE_COPY)}</p>`);
  }
  return blocks;
}

function buildManualReviewEmail(details: InstantQuoteEmailDetails) {
  const subject = "We Received Your CleanPerfecto Quote Request";
  const name = firstName(details.name);
  const summaryLines = [
    `Property: ${getInstantQuotePropertyTypeLabel(details.propertyType)}`,
    `Cleaning: ${formatCleaningServiceLabel({
      cleaningType: details.cleaningType,
      moveDirection: details.moveDirection,
      movePackageLevel: details.movePackageLevel,
    })}`,
    `Service address: ${[details.serviceAddress.line1, details.serviceAddress.city, details.serviceAddress.state, details.serviceAddress.zip].filter(Boolean).join(", ")}`,
    ...(details.preferredDate ? [`Preferred date: ${details.preferredDate}`] : []),
  ];

  const text = [
    `Hi ${name},`,
    "",
    "Thank you for contacting CleanPerfecto.",
    "",
    "We received your cleaning request.",
    "",
    "Your service requires a quick review so we can confirm the right scope and pricing.",
    "",
    "Our team will contact you using the information provided.",
    "",
    ...summaryLines,
    "",
    ...extrasText(details.extras, { hasDisplayedTotal: false }),
    `Request reference: ${details.quoteId}`,
    "",
    "CleanPerfecto",
    "Where Clean Meets Perfection",
    "",
    `Questions? Call or text ${SITE_CONTACT.phoneDisplay}.`,
  ].join("\n");

  const html = [
    `<p>Hi ${escapeHtml(name)},</p>`,
    "<p>Thank you for contacting CleanPerfecto.</p>",
    "<p>We received your cleaning request.</p>",
    "<p>Your service requires a quick review so we can confirm the right scope and pricing.</p>",
    "<p>Our team will contact you using the information provided.</p>",
    "<ul>",
    ...summaryLines.map((line) => `<li>${escapeHtml(line)}</li>`),
    "</ul>",
    ...extrasHtml(details.extras, { hasDisplayedTotal: false }),
    `<p><strong>Request reference:</strong> ${escapeHtml(details.quoteId)}</p>`,
    "<p>CleanPerfecto<br/>Where Clean Meets Perfection</p>",
    `<p>Questions? Call or text ${escapeHtml(SITE_CONTACT.phoneDisplay)}.</p>`,
  ].join("");

  return { subject, text, html };
}

function buildPackageEmail(details: InstantQuoteEmailDetails) {
  const subject = "Your CleanPerfecto Cleaning Estimate";
  const name = firstName(details.name);
  const totalLabel = details.hasStartingAtPricing ? "Starting at" : "Estimated prepaid package total";
  const total = formatMoney(details.prepaidPackageTotal as number);
  const perVisit = details.effectivePricePerVisit !== null ? formatMoney(details.effectivePricePerVisit) : null;

  const textLines = [
    `Hi ${name},`,
    "",
    "Thank you for choosing CleanPerfecto.",
    "",
    `Number of visits: ${details.visitCount}`,
    `${totalLabel}: ${total}`,
    ...(perVisit ? [`Effective price per visit: ${perVisit}`] : []),
    "",
    ...buildServiceSummaryLines(details),
    "",
    ...extrasText(details.extras, { hasDisplayedTotal: true }),
    ...firstCleaningOfferLines(details),
    ...(details.hasStartingAtPricing ? [STARTING_AT_LINE, ""] : []),
    NO_PAYMENT_YET_LINE,
    "",
    `Request reference: ${details.quoteId}`,
    "",
    "CleanPerfecto",
    "Where Clean Meets Perfection",
    "",
    `Questions? Call or text ${SITE_CONTACT.phoneDisplay}.`,
  ];

  const text = textLines.join("\n");

  const htmlLines = [
    `<p>Hi ${escapeHtml(name)},</p>`,
    "<p>Thank you for choosing CleanPerfecto.</p>",
    `<p><strong>Number of visits:</strong> ${details.visitCount}<br/>`,
    `<strong>${escapeHtml(totalLabel)}:</strong> ${total}${perVisit ? `<br/><strong>Effective price per visit:</strong> ${perVisit}` : ""}</p>`,
    "<ul>",
    ...buildServiceSummaryLines(details).map((line) => `<li>${escapeHtml(line)}</li>`),
    "</ul>",
    ...extrasHtml(details.extras, { hasDisplayedTotal: true }),
    ...firstCleaningOfferHtml(details),
    ...(details.hasStartingAtPricing ? [`<p>${escapeHtml(STARTING_AT_LINE)}</p>`] : []),
    `<p>${escapeHtml(NO_PAYMENT_YET_LINE)}</p>`,
    `<p><strong>Request reference:</strong> ${escapeHtml(details.quoteId)}</p>`,
    "<p>CleanPerfecto<br/>Where Clean Meets Perfection</p>",
    `<p>Questions? Call or text ${escapeHtml(SITE_CONTACT.phoneDisplay)}.</p>`,
  ];
  const html = htmlLines.join("");

  return { subject, text, html };
}

function buildAutomaticEstimateEmail(details: InstantQuoteEmailDetails) {
  const subject = "Your CleanPerfecto Cleaning Estimate";
  const name = firstName(details.name);
  // Owner-approved 2026-09-27: the customer-facing price is a single
  // number — the range's upper bound (same authoritative field the quote
  // UI shows and the booking flow later persists — see
  // resolveCustomerBookingPrice in src/lib/pricing/customer-booking-price.ts).
  // Never the full range, never recalculated here. Never prefixed "Starting
  // at" (2026-09-27 correction) — $range.upper is the upper bound, not a
  // starting/low price, and STARTING_AT_LINE below already explains the
  // separate starting-at-add-on caveat when hasStartingAtPricing is true.
  const range = details.range as { lower: number; upper: number };
  const priceLine = `$${range.upper}`;

  const textLines = [
    `Hi ${name},`,
    "",
    "Thank you for choosing CleanPerfecto.",
    "",
    "Your estimated cleaning price:",
    "",
    priceLine,
    "",
    ...buildServiceSummaryLines(details),
    "",
    ...extrasText(details.extras, { hasDisplayedTotal: true }),
    ...firstCleaningOfferLines(details),
    ...(details.hasStartingAtPricing ? [STARTING_AT_LINE, ""] : []),
    NO_PAYMENT_YET_LINE,
    "",
    `Request reference: ${details.quoteId}`,
    "",
    "CleanPerfecto",
    "Where Clean Meets Perfection",
    "",
    `Questions? Call or text ${SITE_CONTACT.phoneDisplay}.`,
  ];

  const text = textLines.join("\n");

  const html = [
    `<p>Hi ${escapeHtml(name)},</p>`,
    "<p>Thank you for choosing CleanPerfecto.</p>",
    "<p>Your estimated cleaning price:</p>",
    `<p style="font-size:1.25em"><strong>${escapeHtml(priceLine)}</strong></p>`,
    "<ul>",
    ...buildServiceSummaryLines(details).map((line) => `<li>${escapeHtml(line)}</li>`),
    "</ul>",
    ...extrasHtml(details.extras, { hasDisplayedTotal: true }),
    ...firstCleaningOfferHtml(details),
    ...(details.hasStartingAtPricing ? [`<p>${escapeHtml(STARTING_AT_LINE)}</p>`] : []),
    `<p>${escapeHtml(NO_PAYMENT_YET_LINE)}</p>`,
    `<p><strong>Request reference:</strong> ${escapeHtml(details.quoteId)}</p>`,
    "<p>CleanPerfecto<br/>Where Clean Meets Perfection</p>",
    `<p>Questions? Call or text ${escapeHtml(SITE_CONTACT.phoneDisplay)}.</p>`,
  ].join("");

  return { subject, text, html };
}

/**
 * Customer-friendly confirmation email. Built entirely from
 * InstantQuoteEmailDetails (trusted server values) — never exposes
 * multipliers, supplies/travel internals, identity matching, manual review
 * reason codes, pricing_snapshot, or any database detail. Never invents a
 * discount percentage or a guaranteed final price; a starting-at result is
 * always labeled as such, and payment is never mentioned as available yet.
 */
export function buildInstantQuoteCustomerEmail(details: InstantQuoteEmailDetails) {
  if (details.estimateType === "manual_review" || details.range === null) {
    return buildManualReviewEmail(details);
  }
  if (details.prepaidPackageTotal !== null) {
    return buildPackageEmail(details);
  }
  return buildAutomaticEstimateEmail(details);
}
