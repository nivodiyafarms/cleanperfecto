import type {
  AddOnId,
  ManualQuoteAddOnResult,
  PricedAddOnResult,
  QuantifiedAddOnId,
  QuantifiedAddOnResult,
  QuantifiedAddOnSelection,
} from "./types";

export type AddOnPricingKind = "fixed" | "starting_at" | "manual_quote";

export interface AddOnDefinition {
  id: AddOnId;
  label: string;
  kind: AddOnPricingKind;
  /** Dollar contribution used in calculation. Present only for fixed/starting_at — manual_quote add-ons never receive an invented amount. */
  amount?: number;
}

/**
 * Indoor add-ons requiring/replacing one another so the server never
 * double-charges even if a manipulated request submits overlapping ids —
 * see stripOverlappingIndoorAddOns below.
 */
export const REFRIGERATOR_OVEN_BUNDLE_COMPONENTS: AddOnId[] = ["inside_refrigerator", "inside_oven"];

/** The three interior add-ons a Complete Move-In/Move-Out package folds in — never separately chargeable once Complete is selected. See calculate-estimate.ts's Complete-package handling. */
export const COMPLETE_MOVE_PACKAGE_ADD_ONS: AddOnId[] = [
  "inside_refrigerator",
  "inside_oven",
  "refrigerator_oven_bundle",
  "inside_cabinets_drawers",
];

/** Approved add-on catalog — owner message 2026-08-12 ("ADD-ON UPDATE"), Oven Interior/Bundle updated by the 2026-08-30 pricing hotfix. */
export const ADD_ON_CATALOG: Record<AddOnId, AddOnDefinition> = {
  inside_oven: { id: "inside_oven", label: "Oven Interior", kind: "fixed", amount: 30 },
  inside_refrigerator: {
    id: "inside_refrigerator",
    label: "Refrigerator Interior",
    kind: "fixed",
    amount: 35,
  },
  refrigerator_oven_bundle: {
    id: "refrigerator_oven_bundle",
    label: "Refrigerator + Oven Bundle",
    kind: "fixed",
    amount: 55,
  },
  inside_cabinets_drawers: {
    id: "inside_cabinets_drawers",
    label: "Inside Cabinets & Drawers",
    kind: "starting_at",
    amount: 40,
  },
  extra_pet_hair_removal: {
    id: "extra_pet_hair_removal",
    label: "Extra Pet Hair Removal",
    kind: "starting_at",
    amount: 20,
  },
  carpet_shampooing: {
    id: "carpet_shampooing",
    label: "Carpet Shampooing",
    kind: "manual_quote",
  },
  heavy_organization: {
    id: "heavy_organization",
    label: "Heavy Organization",
    kind: "manual_quote",
  },
  additional_interior_window_detailing: {
    id: "additional_interior_window_detailing",
    label: "Additional Interior Window Detailing",
    kind: "manual_quote",
  },
  boxing_packing: {
    id: "boxing_packing",
    label: "Boxing & Packing",
    kind: "manual_quote",
  },
};

export interface AddOnClassification {
  priced: PricedAddOnResult[];
  pricedTotal: number;
  manual: ManualQuoteAddOnResult[];
}

/**
 * When the Refrigerator + Oven Bundle is selected alongside either (or both)
 * of its standalone components, the bundle wins and the standalone
 * components are dropped — automatic optimization rather than rejecting the
 * request, so a manipulated submission of Bundle + Refrigerator + Oven still
 * charges exactly $55, never $55 + $35 + $30. Order-independent and applies
 * before classifyAddOns runs, for both a one-off request's addOnIds and each
 * visit's own selection in a prepaid package.
 */
export function resolveIndoorAddOnOverlap(addOnIds: AddOnId[]): AddOnId[] {
  const ids = new Set(addOnIds);
  if (ids.has("refrigerator_oven_bundle")) {
    for (const component of REFRIGERATOR_OVEN_BUNDLE_COMPONENTS) {
      ids.delete(component);
    }
  }
  return Array.from(ids);
}

export interface CompletePackageAddOnSplit {
  /** addOnIds with every Complete-package-included item removed. */
  remaining: AddOnId[];
  /** The Complete-package-included items that were present and stripped, deduplicated, in catalog order. */
  included: ManualQuoteAddOnResult[];
}

/**
 * A Complete Move-In/Move-Out package folds in Refrigerator/Oven/Cabinet
 * Interior automatically — they must never remain independently chargeable,
 * even if a manipulated request submits Complete + all three standalone
 * add-ons. Enforced here server-side, not merely by disabling UI checkboxes.
 */
export function splitCompletePackageAddOns(addOnIds: AddOnId[]): CompletePackageAddOnSplit {
  const includedSet = new Set(COMPLETE_MOVE_PACKAGE_ADD_ONS);
  const remaining: AddOnId[] = [];
  const included: ManualQuoteAddOnResult[] = [];

  for (const id of new Set(addOnIds)) {
    if (includedSet.has(id)) {
      included.push({ id, label: ADD_ON_CATALOG[id].label });
    } else {
      remaining.push(id);
    }
  }

  return { remaining, included };
}

/** Deduplicates repeated ids so a double-submitted add-on can't double-charge. */
export function classifyAddOns(addOnIds: AddOnId[]): AddOnClassification {
  const priced: PricedAddOnResult[] = [];
  const manual: ManualQuoteAddOnResult[] = [];

  for (const id of new Set(resolveIndoorAddOnOverlap(addOnIds))) {
    const definition = ADD_ON_CATALOG[id];
    if (definition.kind === "manual_quote") {
      manual.push({ id: definition.id, label: definition.label });
    } else {
      priced.push({
        id: definition.id,
        label: definition.label,
        amount: definition.amount as number,
        pricingKind: definition.kind,
      });
    }
  }

  const pricedTotal = priced.reduce((sum, addOn) => sum + addOn.amount, 0);
  return { priced, pricedTotal, manual };
}

// ---------------------------------------------------------------------------
// Quantified add-ons — priced per unit rather than as a flat presence/
// absence charge (owner-approved hotfix, 2026-08-30). Kept as a parallel
// mechanism to ADD_ON_CATALOG/classifyAddOns rather than forcing a quantity
// into the boolean AddOnId model.
// ---------------------------------------------------------------------------

/**
 * Flat per-unit pricing for quantified add-ons (windows per pane, sofa per seat).
 */
export interface QuantifiedAddOnDefinition {
  id: QuantifiedAddOnId;
  label: string;
  /** Flat dollars per unit (e.g. $10 per window pane, $19 per sofa seat). */
  perUnitAmount: number;
}

/**
 * Technical input safeguard shared by UI steppers and server validators —
 * not a service promise. Quantities above this are rejected, never silently dropped.
 */
export const MAX_QUANTIFIED_ADD_ON_QUANTITY = 1_000;

export const QUANTIFIED_ADD_ON_CATALOG: Record<QuantifiedAddOnId, QuantifiedAddOnDefinition> = {
  interior_window_detailing: {
    id: "interior_window_detailing",
    label: "Interior Window Detailing",
    perUnitAmount: 10,
  },
  exterior_window_cleaning: {
    id: "exterior_window_cleaning",
    label: "Exterior Window Cleaning",
    perUnitAmount: 10,
  },
  sofa_cleaning: {
    id: "sofa_cleaning",
    label: "Sofa / Couch Cleaning",
    perUnitAmount: 19,
  },
};

/** Approved customer wording for exterior window cleaning — CleanPerfecto has equipment for higher windows too, so this must not imply ground-level-only. */
export const EXTERIOR_WINDOW_CUSTOMER_NOTE = "Safely reachable windows only.";

/** Owner-approved public short line for sofa/couch cleaning (homepage / marketing). */
export const SOFA_CLEANING_PUBLIC_SHORT_LINE = "Sofa deep cleaning — $19 per seat";

/** Quote-wizard stepper label — seats may span multiple sofas. */
export const SOFA_CLEANING_STEPPER_LABEL = "Total sofa/couch seats";

/** Owner-approved detail copy for the dedicated Add-ons page (pricing only; method/fabric/sectional counting stay on request). */
export const SOFA_CLEANING_DETAIL_COPY =
  "Flat $19 per seat for any quantity. Seats may span multiple sofas. Additional details confirmed on request.";

/** Prepaid packages cannot price sofa correctly yet — never accept sofa on a package without charging for it. */
export const SOFA_PREPAID_UNAVAILABLE_MESSAGE =
  "Sofa / couch cleaning is not available on prepaid packages yet. Book a regular cleaning with sofa seats, or remove sofa cleaning to buy a prepaid package.";

/** Minimum positive integer quantity that can be priced (always 1 for flat per-unit catalog entries). */
export function quantifiedAddOnMinQuantity(definition: QuantifiedAddOnDefinition): number {
  void definition;
  return 1;
}

/**
 * Server-authoritative amount for a quantity. Returns null when the quantity
 * is not a positive integer or exceeds the technical cap — never invents a dollar amount.
 */
export function quantifiedAddOnAmount(
  definition: QuantifiedAddOnDefinition,
  quantity: number
): number | null {
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_QUANTIFIED_ADD_ON_QUANTITY) {
    return null;
  }
  return quantity * definition.perUnitAmount;
}

/** True when the selection includes at least one sofa/couch seat. */
export function selectionIncludesSofaCleaning(
  selections: QuantifiedAddOnSelection[] | undefined | null
): boolean {
  if (!selections) return false;
  return selections.some((entry) => entry.id === "sofa_cleaning" && entry.quantity > 0);
}

export type ValidateQuantifiedAddOnsResult =
  | { ok: true; value: QuantifiedAddOnSelection[] }
  | { ok: false; errors: string[] };

/**
 * Shared server validator for quantified add-ons (instant quote, customization,
 * checkout). Rejects fractions, negatives, non-numeric values, quantities above
 * the technical cap, unknown ids, and duplicate ids — never silently drops a
 * bad quantity.
 */
export function validateQuantifiedAddOnSelections(raw: unknown): ValidateQuantifiedAddOnsResult {
  if (raw === undefined) {
    return { ok: true, value: [] };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, errors: ["quantifiedAddOns must be an array of { id, quantity }"] };
  }
  if (raw.length === 0) {
    return { ok: true, value: [] };
  }

  const errors: string[] = [];
  const result: QuantifiedAddOnSelection[] = [];
  const seen = new Set<QuantifiedAddOnId>();

  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      errors.push("each quantifiedAddOns entry must be an object with id and quantity");
      continue;
    }
    const { id, quantity } = entry as Record<string, unknown>;
    if (typeof id !== "string" || !(id in QUANTIFIED_ADD_ON_CATALOG)) {
      errors.push("quantifiedAddOns contains an unrecognized id");
      continue;
    }
    const quantifiedId = id as QuantifiedAddOnId;
    if (seen.has(quantifiedId)) {
      errors.push(
        quantifiedId === "sofa_cleaning"
          ? "duplicate sofa_cleaning entries are not allowed"
          : `duplicate quantified add-on id: ${quantifiedId}`
      );
      continue;
    }
    if (typeof quantity !== "number" || !Number.isFinite(quantity)) {
      errors.push("quantifiedAddOns quantity must be a number");
      continue;
    }
    if (!Number.isInteger(quantity)) {
      errors.push("quantifiedAddOns quantity must be an integer (fractions are not allowed)");
      continue;
    }
    if (quantity <= 0) {
      errors.push("quantifiedAddOns quantity must be a positive integer");
      continue;
    }
    if (quantity > MAX_QUANTIFIED_ADD_ON_QUANTITY) {
      errors.push(`quantifiedAddOns quantity cannot exceed ${MAX_QUANTIFIED_ADD_ON_QUANTITY}`);
      continue;
    }
    seen.add(quantifiedId);
    result.push({ id: quantifiedId, quantity });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value: result };
}

export interface QuantifiedAddOnClassification {
  priced: QuantifiedAddOnResult[];
  pricedTotal: number;
}

/**
 * Prices already-validated quantified selections. Callers that accept
 * untrusted input must run validateQuantifiedAddOnSelections first — this
 * helper never invents amounts for invalid quantities. Duplicate ids in a
 * trusted list are summed (defensive); the shared validator rejects duplicates.
 */
export function classifyQuantifiedAddOns(
  selections: QuantifiedAddOnSelection[] | undefined
): QuantifiedAddOnClassification {
  if (!selections || selections.length === 0) {
    return { priced: [], pricedTotal: 0 };
  }

  const quantitiesById = new Map<QuantifiedAddOnId, number>();
  for (const selection of selections) {
    if (
      !Number.isInteger(selection.quantity) ||
      selection.quantity <= 0 ||
      selection.quantity > MAX_QUANTIFIED_ADD_ON_QUANTITY
    ) {
      continue;
    }
    quantitiesById.set(selection.id, (quantitiesById.get(selection.id) ?? 0) + selection.quantity);
  }

  const priced: QuantifiedAddOnResult[] = [];
  for (const [id, quantity] of quantitiesById) {
    const definition = QUANTIFIED_ADD_ON_CATALOG[id];
    const amount = quantifiedAddOnAmount(definition, quantity);
    if (amount === null) {
      continue;
    }
    priced.push({ id, label: definition.label, quantity, amount });
  }

  const pricedTotal = priced.reduce((sum, item) => sum + item.amount, 0);
  return { priced, pricedTotal };
}
