// Copy and session rules for the first-cleaning offer popup and the
// "ongoing offer" card on the Offers & Rewards page.
// Both read the centralized getActiveFirstCleaningOffer, so a future offer
// configured there appears automatically and an expired offer disappears.

import {
  DECEMBER_OFFER_HEADLINE,
  DECEMBER_OFFER_QUALIFICATION,
  NEW_YEAR_OFFER_HEADLINE,
  NEW_YEAR_OFFER_TIMING_LABEL,
  OFFER_TIMEZONE,
  getActiveFirstCleaningOffer,
  type ActiveFirstCleaningOffer,
} from "@/lib/offers/first-cleaning-offer";

export const OFFER_POPUP_STORAGE_PREFIX = "cp-offer-popup-seen:";
export const FIRST_CLEANING_OFFER_TERMS_HREF = "/terms#first-cleaning-offer";

/** Qualification line shared by every first-cleaning offer phase. */
export const OFFER_QUALIFICATION_TEXT = DECEMBER_OFFER_QUALIFICATION;

export interface OfferPopupContent {
  offerVersion: string;
  eyebrow: string;
  headline: string;
  endsLabel: string;
  qualification: string;
  ctaLabel: string;
}

/** sessionStorage key for one offer version, so a new offer can show again. */
export function offerPopupStorageKey(offerVersion: string): string {
  return `${OFFER_POPUP_STORAGE_PREFIX}${offerVersion}`;
}

/**
 * "Ends Dec 31, 2026, 11:59 PM CT" — expiresAt is the exclusive end instant,
 * so the label uses the last minute the offer is still active.
 */
export function formatOfferEndsLabel(expiresAt: string): string {
  const lastActiveMs = new Date(expiresAt).getTime() - 60_000;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: OFFER_TIMEZONE,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(new Date(lastActiveMs));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `Ends ${get("month")} ${get("day")}, ${get("year")}, ${get("hour")}:${get("minute")} ${get("dayPeriod")} CT`;
}

export function buildOfferContent(offer: ActiveFirstCleaningOffer): OfferPopupContent {
  const headline =
    offer.offerType === "december"
      ? DECEMBER_OFFER_HEADLINE
      : offer.offerType === "newyear"
        ? NEW_YEAR_OFFER_HEADLINE
        : `Save up to ${offer.percent}% on your first cleaning.`;
  // No end date for an offer without a scheduled end (New Year offer).
  const endsLabel = offer.expiresAt ? formatOfferEndsLabel(offer.expiresAt) : NEW_YEAR_OFFER_TIMING_LABEL;
  return {
    offerVersion: offer.offerVersion,
    eyebrow: "Limited-time offer for new customers",
    headline,
    endsLabel,
    qualification: OFFER_QUALIFICATION_TEXT,
    ctaLabel: "Get My Cleaning Quote",
  };
}

/** Content for the offer active at `now`, or null when no offer is active. */
export function getActiveOfferContent(now: Date): OfferPopupContent | null {
  const offer = getActiveFirstCleaningOffer(now);
  return offer ? buildOfferContent(offer) : null;
}
