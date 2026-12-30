import type { AttributionRecord, MarketingChannel } from "./types";

const CHANNEL_LABELS: Record<MarketingChannel, string> = {
  google_ads: "Google Ads",
  paid: "Paid advertising",
  google_business_profile: "Google Business Profile",
  google_organic: "Google Organic",
  social: "Social Media",
  offline: "Offline Marketing",
  referral_website: "Referral Website",
  direct_unknown: "Direct / Unknown",
};

export function formatMarketingChannelLabel(channel: MarketingChannel | null | undefined): string {
  if (!channel) return "Not tracked";
  return CHANNEL_LABELS[channel] ?? channel;
}

/** Compact badge text for the admin Quotes list. */
export function formatMarketingChannelBadge(attribution: AttributionRecord | null | undefined): string {
  if (!attribution) return "Not tracked";
  return formatMarketingChannelLabel(attribution.channel);
}

export function isAttributionRecord(value: unknown): value is AttributionRecord {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    row.version === 1 &&
    typeof row.channel === "string" &&
    row.channel in CHANNEL_LABELS &&
    typeof row.firstVisitAt === "string"
  );
}
