import type { LeadSource } from "@/lib/instant-quote/types";

/** "How did you hear about us?" options — ids match the quote_requests.lead_source CHECK constraint. */
export const LEAD_SOURCE_OPTIONS: { id: LeadSource; label: string }[] = [
  { id: "google", label: "Google" },
  { id: "facebook_instagram", label: "Facebook / Instagram" },
  { id: "referral", label: "Friend / Referral" },
  { id: "apartment_flyer_business_card", label: "Apartment / Flyer / Business Card" },
  { id: "returning_customer", label: "Returning Customer" },
  { id: "other", label: "Other" },
];

export function isLeadSource(value: string): value is LeadSource {
  return LEAD_SOURCE_OPTIONS.some((option) => option.id === value);
}
