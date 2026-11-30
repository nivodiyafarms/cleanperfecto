import {
  MAX_QUANTIFIED_ADD_ON_QUANTITY,
  QUANTIFIED_ADD_ON_CATALOG,
  classifyQuantifiedAddOns,
  validateQuantifiedAddOnSelections,
} from "@/lib/pricing/add-ons";
import { roundToCents } from "@/lib/pricing/money";
import type {
  QuantifiedAddOnId,
  QuantifiedAddOnResult,
  QuantifiedAddOnSelection,
} from "@/lib/pricing/types";

/**
 * Visit-level quantified extras pricing against already-included
 * package/plan/booking quantities. Uses saved unit prices from the inclusion
 * snapshot when an id was already included (never reprices an unchanged
 * inclusion line). Charges only the positive difference vs included — never
 * re-charges the included amount, never invents a second sofa system.
 */
export interface VisitQuantifiedPricing {
  /** Full this-visit selection with durable amounts (saved unit price when included). */
  priced: QuantifiedAddOnResult[];
  pricedTotal: number;
  /** Snapshot lines already covered by package/plan/booking base. */
  included: QuantifiedAddOnResult[];
  includedTotal: number;
  /** Customer-owed quantified portion for THIS visit only. */
  extraAmount: number;
}

function unitPriceFromSaved(entry: QuantifiedAddOnResult): number {
  if (entry.quantity <= 0) return QUANTIFIED_ADD_ON_CATALOG[entry.id].perUnitAmount;
  return entry.amount / entry.quantity;
}

/**
 * Price a this-visit quantified selection against included lines from an
 * existing booking_order / recurring_scope / package snapshot.
 */
export function priceVisitQuantifiedAddOns(
  thisVisit: QuantifiedAddOnSelection[] | undefined,
  included: QuantifiedAddOnResult[] | undefined
): VisitQuantifiedPricing {
  const includedList = included ?? [];
  const includedById = new Map<QuantifiedAddOnId, QuantifiedAddOnResult>();
  for (const entry of includedList) {
    includedById.set(entry.id, entry);
  }
  const includedTotal = roundToCents(includedList.reduce((sum, entry) => sum + entry.amount, 0));

  const selections = thisVisit ?? [];
  if (selections.length === 0) {
    return {
      priced: [],
      pricedTotal: 0,
      included: includedList,
      includedTotal,
      extraAmount: 0,
    };
  }

  const priced: QuantifiedAddOnResult[] = [];
  for (const selection of selections) {
    const definition = QUANTIFIED_ADD_ON_CATALOG[selection.id];
    // Explicit this-visit 0 is a durable override (stored on the visit
    // pricing_snapshot). It must not charge extra and must not invent a
    // credit/refund against included package/plan quantity.
    if (selection.quantity === 0) {
      priced.push({
        id: selection.id,
        label: definition.label,
        quantity: 0,
        amount: 0,
      });
      continue;
    }
    const saved = includedById.get(selection.id);
    if (saved && saved.quantity === selection.quantity) {
      // Unchanged inclusion — keep the exact saved amount (do not reprice).
      priced.push({ ...saved });
      continue;
    }
    const unit = saved ? unitPriceFromSaved(saved) : definition.perUnitAmount;
    priced.push({
      id: selection.id,
      label: definition.label,
      quantity: selection.quantity,
      amount: roundToCents(selection.quantity * unit),
    });
  }

  const pricedTotal = roundToCents(priced.reduce((sum, entry) => sum + entry.amount, 0));
  const extraAmount = roundToCents(Math.max(0, pricedTotal - includedTotal));

  return {
    priced,
    pricedTotal,
    included: includedList,
    includedTotal,
    extraAmount,
  };
}

export type ParsedQuantifiedAddOnsFromFormData =
  | { ok: true; value: QuantifiedAddOnSelection[]; explicitIds: QuantifiedAddOnId[] }
  | { ok: false; errors: string[] };

/**
 * Parse quantified extras from FormData fields named `quantified_<id>`.
 * - Missing/blank field = omitted (not listed in `explicitIds`).
 * - Explicit `0` = this-visit override of none (listed in `explicitIds` AND
 *   present in `value` with quantity 0 so it can be stored on the visit
 *   pricing_snapshot and survive reload — distinct from "inherit inclusion").
 * - Positive integer = selected quantity.
 * Rejects invalid quantities via the shared positive catalog validator for
 * non-zero values — never silently drops a bad value. Catalog checkout /
 * quote paths still use validateQuantifiedAddOnSelections directly and
 * continue to require quantity > 0.
 */
export function parseQuantifiedAddOnsFromFormData(formData: FormData): ParsedQuantifiedAddOnsFromFormData {
  const raw: QuantifiedAddOnSelection[] = [];
  const explicitZeros: QuantifiedAddOnSelection[] = [];
  const explicitIds: QuantifiedAddOnId[] = [];
  for (const id of Object.keys(QUANTIFIED_ADD_ON_CATALOG) as QuantifiedAddOnId[]) {
    const field = formData.get(`quantified_${id}`);
    if (field === null || String(field).trim() === "") continue;
    explicitIds.push(id);
    const quantity = Number(String(field).trim());
    // Explicit 0 = this-visit override; keep out of the positive catalog validator.
    if (quantity === 0) {
      explicitZeros.push({ id, quantity: 0 });
      continue;
    }
    raw.push({ id, quantity });
  }
  const validated = validateQuantifiedAddOnSelections(raw.length > 0 ? raw : undefined);
  if (!validated.ok) return validated;
  return { ok: true, value: [...validated.value, ...explicitZeros], explicitIds };
}

/**
 * Apply a form submission onto the prior this-visit selection.
 * - No quantified fields submitted → `undefined` (caller keeps prior / inclusions).
 * - Explicit 0 sets that id to quantity 0 (durable visit override).
 * - Explicit positive sets that id.
 * - Omitted ids keep their prior quantity (including a prior explicit 0).
 */
export function mergeQuantifiedAddOnsFromFormSubmission(
  prior: QuantifiedAddOnSelection[],
  parsed: { value: QuantifiedAddOnSelection[]; explicitIds: QuantifiedAddOnId[] }
): QuantifiedAddOnSelection[] | undefined {
  if (parsed.explicitIds.length === 0) return undefined;
  const byId = new Map<QuantifiedAddOnId, number>(prior.map((entry) => [entry.id, entry.quantity]));
  const submitted = new Map(parsed.value.map((entry) => [entry.id, entry.quantity]));
  for (const id of parsed.explicitIds) {
    const quantity = submitted.get(id);
    if (quantity === undefined) byId.delete(id);
    else byId.set(id, quantity);
  }
  return Array.from(byId.entries()).map(([id, quantity]) => ({ id, quantity }));
}

/**
 * Prefill quantity: visit this-visit snapshot first (including explicit 0),
 * else package/plan/booking inclusion. Absent from the visit snapshot means
 * inherit — never treat a missing id as both "cleared" and "inherit".
 */
export function resolveDisplayedQuantifiedQuantity(
  id: QuantifiedAddOnId,
  visitPricingSnapshot: unknown,
  inclusionSnapshot: unknown
): number {
  const fromVisit = quantifiedSelectionFromVisitSnapshot(visitPricingSnapshot).find((entry) => entry.id === id);
  if (fromVisit !== undefined) return fromVisit.quantity;
  const fromInclusion = quantifiedResultsFromPricingSnapshot(inclusionSnapshot).find((entry) => entry.id === id);
  return fromInclusion?.quantity ?? 0;
}

/**
 * Read already-persisted this-visit quantified selection from a visit
 * pricing_snapshot. Allows quantity 0 (explicit this-visit clear) — the
 * catalog validator still rejects 0 on quotes/checkout/package purchase.
 */
export function quantifiedSelectionFromVisitSnapshot(
  pricingSnapshot: unknown
): QuantifiedAddOnSelection[] {
  if (!pricingSnapshot || typeof pricingSnapshot !== "object") return [];
  const snap = pricingSnapshot as { quantifiedAddOns?: unknown };
  if (!Array.isArray(snap.quantifiedAddOns)) return [];

  const out: QuantifiedAddOnSelection[] = [];
  const seen = new Set<QuantifiedAddOnId>();
  for (const entry of snap.quantifiedAddOns) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as { id?: unknown; quantity?: unknown };
    if (typeof row.id !== "string" || !(row.id in QUANTIFIED_ADD_ON_CATALOG)) continue;
    const id = row.id as QuantifiedAddOnId;
    if (seen.has(id)) continue;
    if (typeof row.quantity !== "number" || !Number.isFinite(row.quantity) || !Number.isInteger(row.quantity)) {
      continue;
    }
    // Visit overrides may be 0; reject negatives and over-cap noise.
    if (row.quantity < 0 || row.quantity > MAX_QUANTIFIED_ADD_ON_QUANTITY) continue;
    seen.add(id);
    out.push({ id, quantity: row.quantity });
  }
  return out;
}

/** Read saved included/priced quantified lines from a CalculationResult-shaped snapshot. */
export function quantifiedResultsFromPricingSnapshot(snapshot: unknown): QuantifiedAddOnResult[] {
  if (!snapshot || typeof snapshot !== "object") return [];
  const root = snapshot as { result?: { quantifiedAddOns?: unknown }; quantifiedAddOns?: unknown };
  const list = Array.isArray(root.result?.quantifiedAddOns)
    ? root.result!.quantifiedAddOns
    : Array.isArray(root.quantifiedAddOns)
      ? root.quantifiedAddOns
      : null;
  if (!list) return [];
  const out: QuantifiedAddOnResult[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Partial<QuantifiedAddOnResult>;
    if (
      typeof row.id === "string" &&
      row.id in QUANTIFIED_ADD_ON_CATALOG &&
      typeof row.label === "string" &&
      typeof row.quantity === "number" &&
      Number.isInteger(row.quantity) &&
      row.quantity > 0 &&
      typeof row.amount === "number" &&
      Number.isFinite(row.amount)
    ) {
      out.push({
        id: row.id as QuantifiedAddOnId,
        label: row.label,
        quantity: row.quantity,
        amount: row.amount,
      });
    }
  }
  return out;
}

/** Catalog-price a selection when no saved snapshot lines exist (fresh this-visit add). */
export function catalogPriceQuantifiedAddOns(
  selections: QuantifiedAddOnSelection[] | undefined
): QuantifiedAddOnResult[] {
  return classifyQuantifiedAddOns(selections).priced;
}
