import type { AddOnDefinition } from "@/lib/pricing/add-ons";

/**
 * Display-only helpers for customer-facing add-on price wording.
 * Numbers must come from the pricing catalogs — never hard-coded duplicates.
 * These strings are presentation only and must not feed charging logic.
 */

/** Fixed / starting-at amounts: `$35` / `+$35` / `Starting at $40` → `From $35`. */
export function formatFromAmount(amount: number): string {
  return `From $${amount}`;
}

/** Indoor catalog add-on price label for fixed and starting_at kinds. */
export function formatCatalogAddOnPrice(
  definition: Pick<AddOnDefinition, "kind" | "amount">,
): string {
  if (
    (definition.kind === "fixed" || definition.kind === "starting_at") &&
    definition.amount !== undefined
  ) {
    return formatFromAmount(definition.amount);
  }
  return "Price to be confirmed";
}

/** Interior / exterior window panes: `$10 each` → `From $10 per pane`. */
export function formatWindowPanePrice(perUnitAmount: number): string {
  return `From $${perUnitAmount} per pane`;
}

/** Sofa seats: `$19 per seat` / `$19 each` → `From $19 per seat`. */
export function formatSofaSeatPrice(perUnitAmount: number): string {
  return `From $${perUnitAmount} per seat`;
}

/**
 * Add-ons page sofa short line — overrides SOFA_CLEANING_PUBLIC_SHORT_LINE at
 * the display layer without editing pricing/add-ons.ts.
 */
export function formatSofaPublicShortLine(perUnitAmount: number): string {
  return `Sofa deep cleaning — From $${perUnitAmount} per seat`;
}

/**
 * Dedicated-room homepage pair.
 * Middle separator is U+00B7 with a space on each side.
 */
export function formatSpecialRoomHomepagePrice(
  standardAmount: number,
  deepOrMoveAmount: number,
): string {
  return `From $${standardAmount} · Standard / From $${deepOrMoveAmount} · Deep or Move`;
}
