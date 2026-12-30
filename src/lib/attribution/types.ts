/**
 * First-touch marketing attribution captured in a signed first-party cookie
 * and persisted on quote_requests / booking_orders. Never includes PII, IP,
 * or a full referring URL. Distinct from customer-reported lead_source and
 * from referral_code.
 */

export const ATTRIBUTION_SCHEMA_VERSION = 1 as const;

/** Priority-ordered marketing channel labels (stored machine ids). */
export type MarketingChannel =
  | "google_ads"
  | "paid"
  | "google_business_profile"
  | "google_organic"
  | "social"
  | "offline"
  | "referral_website"
  | "direct_unknown";

/** Raw first-touch signals before channel classification. */
export interface FirstTouchSignals {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
  gclid: string | null;
  referringDomain: string | null;
  landingPath: string | null;
  firstVisitAt: string;
}

/** Cookie payload (versioned). Channel is NOT stored in the cookie — classified server-side at quote save. */
export interface AttributionCookiePayload extends FirstTouchSignals {
  v: typeof ATTRIBUTION_SCHEMA_VERSION;
}

/** Persisted JSONB shape on quote_requests.attribution / booking_orders.attribution. */
export interface AttributionRecord extends FirstTouchSignals {
  version: typeof ATTRIBUTION_SCHEMA_VERSION;
  channel: MarketingChannel;
}

/** Browser-supplied capture input (untrusted). */
export interface AttributionCaptureInput {
  pathname: string;
  search: string;
  referrer: string;
}
