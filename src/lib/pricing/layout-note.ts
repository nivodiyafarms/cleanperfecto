import {
  AUTO_QUOTE_MAX_BATHROOMS,
  AUTO_QUOTE_MAX_BEDROOMS,
  AUTO_QUOTE_MAX_SQFT,
  MAX_AUTO_QUOTE_SQFT_BY_BEDROOMS,
  maxAutoQuoteBathroomsForBedrooms,
} from "./square-footage";

/** Friendly prompt shown when an unusual bathroom/bedroom ratio or square footage sends a home to a custom quote. */
export const LAYOUT_NOTE_PROMPT =
  "Your home's bathroom or square-footage layout needs a quick custom quote — please add a short note about your layout so we can send an accurate price.";

/** Matches the quote_requests.message validation limit (validate-input.ts). */
export const LAYOUT_NOTE_MAX_LENGTH = 2000;

export interface HomeLayoutInput {
  bedrooms: number;
  fullBathrooms: number;
  halfBathrooms: number;
  squareFeet?: number | null;
}

/**
 * True when the home trips one of the simplified manual-review guardrails
 * (finalized 2026-12-25): bathrooms > max(1.5, bedrooms + 1), or square
 * footage above the bedroom count's auto-quote cap. Mirrors
 * calculate-estimate.ts so the quote form can ask for a layout note.
 */
export function needsLayoutNote(input: HomeLayoutInput): boolean {
  const bedrooms = input.bedrooms;
  if (!Number.isFinite(bedrooms) || bedrooms < 0) return false;
  const bathrooms = input.fullBathrooms + input.halfBathrooms * 0.5;
  if (bathrooms > maxAutoQuoteBathroomsForBedrooms(bedrooms) + 1e-9) return true;
  const cap = MAX_AUTO_QUOTE_SQFT_BY_BEDROOMS[Math.max(0, Math.floor(bedrooms))];
  if (
    input.squareFeet !== undefined &&
    input.squareFeet !== null &&
    Number.isFinite(input.squareFeet) &&
    cap !== undefined &&
    input.squareFeet > cap
  ) {
    return true;
  }
  return false;
}

export type LayoutNoteTrigger = "bathrooms" | "square_feet" | "both" | "overall_limit";

export const LAYOUT_NOTE_PROMPTS: Record<LayoutNoteTrigger, string> = {
  bathrooms: "Your bathroom count is higher than typical for this bedroom count. Please briefly describe your home's layout.",
  square_feet: "Your home is larger than typical for this bedroom count. Please briefly describe your home's layout.",
  both: "Your home's size and bathroom count are higher than typical for this bedroom count. Please briefly describe its layout.",
  overall_limit: "Your home requires a custom estimate. Please share any additional details.",
};

export const LAYOUT_NOTE_LABEL = "Home layout details";
export const LAYOUT_NOTE_PLACEHOLDER = "e.g., extra living areas, additional bathrooms, converted rooms.";

/**
 * Which manual-review trigger the layout-note prompt should describe, or null
 * when the home doesn't trip a bathroom/size/overall auto-quote guardrail.
 * Copy/UI only — mirrors the thresholds in calculate-estimate.ts without
 * changing them.
 */
export function layoutNoteTrigger(input: HomeLayoutInput): LayoutNoteTrigger | null {
  const bedrooms = input.bedrooms;
  if (!Number.isFinite(bedrooms) || bedrooms < 0) return null;
  const bathrooms = input.fullBathrooms + input.halfBathrooms * 0.5;
  const sqft =
    input.squareFeet !== undefined && input.squareFeet !== null && Number.isFinite(input.squareFeet) ? input.squareFeet : null;

  if (bedrooms > AUTO_QUOTE_MAX_BEDROOMS || bathrooms > AUTO_QUOTE_MAX_BATHROOMS + 1e-9 || (sqft !== null && sqft > AUTO_QUOTE_MAX_SQFT)) {
    return "overall_limit";
  }
  const extraBathrooms = bathrooms > maxAutoQuoteBathroomsForBedrooms(bedrooms) + 1e-9;
  const cap = MAX_AUTO_QUOTE_SQFT_BY_BEDROOMS[Math.max(0, Math.floor(bedrooms))];
  const extraSqft = sqft !== null && cap !== undefined && sqft > cap;
  if (extraBathrooms && extraSqft) return "both";
  if (extraBathrooms) return "bathrooms";
  if (extraSqft) return "square_feet";
  return null;
}

export function layoutNotePrompt(input: HomeLayoutInput): string | null {
  const trigger = layoutNoteTrigger(input);
  return trigger ? LAYOUT_NOTE_PROMPTS[trigger] : null;
}
