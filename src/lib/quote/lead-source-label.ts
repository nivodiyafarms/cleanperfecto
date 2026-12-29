/** Friendly labels for quote_requests.lead_source (ids match the DB CHECK). */
const LEAD_SOURCE_LABELS: Record<string, string> = {
  google: "Google",
  facebook_instagram: "Facebook / Instagram",
  referral: "Friend / Referral",
  apartment_flyer_business_card: "Apartment / Flyer / Business Card",
  returning_customer: "Returning Customer",
  other: "Other",
};

/**
 * Friendly admin display for quote_requests.lead_source
 * (+ optional lead_source_detail). Null/empty → "Not provided".
 */
export function formatLeadSourceDisplay(
  leadSource: string | null | undefined,
  detail?: string | null
): string {
  if (leadSource == null || leadSource.trim() === "") return "Not provided";
  const label = LEAD_SOURCE_LABELS[leadSource] ?? leadSource;
  const trimmedDetail = detail?.trim();
  if (trimmedDetail) return `${label} — ${trimmedDetail}`;
  return label;
}
