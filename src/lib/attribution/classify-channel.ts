import type { FirstTouchSignals, MarketingChannel } from "./types";

const PAID_MEDIA = new Set([
  "cpc",
  "ppc",
  "paid",
  "paidsearch",
  "paid_search",
  "paid-social",
  "paid_social",
  "paidsocial",
  "display",
  "cpm",
  "cpa",
  "cpl",
  "ads",
  "adwords",
]);

const OFFLINE_MEDIA = new Set([
  "offline",
  "print",
  "flyer",
  "flyers",
  "qr",
  "qrcode",
  "qr_code",
  "directmail",
  "direct_mail",
  "mailer",
  "postcard",
  "yard_sign",
  "yardsign",
  "business_card",
  "businesscard",
]);

const SOCIAL_SOURCES = new Set([
  "facebook",
  "fb",
  "instagram",
  "ig",
  "meta",
  "twitter",
  "x",
  "tiktok",
  "linkedin",
  "youtube",
  "pinterest",
  "nextdoor",
]);

const SOCIAL_DOMAINS = [
  "facebook.com",
  "fb.com",
  "instagram.com",
  "l.facebook.com",
  "lm.facebook.com",
  "m.facebook.com",
  "twitter.com",
  "t.co",
  "x.com",
  "tiktok.com",
  "linkedin.com",
  "youtube.com",
  "youtu.be",
  "pinterest.com",
  "nextdoor.com",
];

function isGoogleHost(domain: string | null): boolean {
  if (!domain) return false;
  return domain === "google.com" || domain.endsWith(".google.com") || /^google\.[a-z.]+$/.test(domain);
}

function isSocialDomain(domain: string | null): boolean {
  if (!domain) return false;
  return SOCIAL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/**
 * Server-side channel classification. Priority order (PR C):
 * 1. Valid GCLID → Google Ads
 * 2. Paid UTM medium → Paid advertising
 * 3. Google + organic + gbp → Google Business Profile
 * 4. Google search referrer / google organic → Google Organic
 * 5. Facebook / Instagram (and other social) → Social Media
 * 6. Tagged flyer / QR / offline → Offline Marketing
 * 7. Other external domain → Referral Website
 * 8. Else → Direct / Unknown
 */
export function classifyMarketingChannel(signals: FirstTouchSignals): MarketingChannel {
  const source = signals.utmSource;
  const medium = signals.utmMedium;
  const campaign = signals.utmCampaign;
  const domain = signals.referringDomain;

  if (signals.gclid) {
    return "google_ads";
  }

  if (medium && PAID_MEDIA.has(medium)) {
    return "paid";
  }

  // Approved GBP website URL:
  // ?utm_source=google&utm_medium=organic&utm_campaign=gbp
  if (
    campaign === "gbp" &&
    (source === "google" || source === "gbp") &&
    (medium === "organic" || medium === "seo" || medium == null)
  ) {
    return "google_business_profile";
  }
  if (campaign === "gbp" && source === "google" && medium === "organic") {
    return "google_business_profile";
  }

  if (source === "google" && (medium === "organic" || medium === "seo")) {
    return "google_organic";
  }
  if (!source && !medium && !campaign && isGoogleHost(domain)) {
    return "google_organic";
  }

  if ((source && SOCIAL_SOURCES.has(source)) || (medium && SOCIAL_SOURCES.has(medium)) || isSocialDomain(domain)) {
    return "social";
  }

  if ((medium && OFFLINE_MEDIA.has(medium)) || (source && OFFLINE_MEDIA.has(source))) {
    return "offline";
  }

  if (domain) {
    return "referral_website";
  }

  return "direct_unknown";
}
