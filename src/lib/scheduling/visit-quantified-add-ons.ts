import {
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

/**
 * Parse quantified extras from FormData fields named `quantified_<id>`
 * (empty/missing = omitted). Rejects invalid quantities via the shared
 * validator — never silently drops a bad value.
 */
export function parseQuantifiedAddOnsFromFormData(
  formData: FormData
): { ok: true; value: QuantifiedAddOnSelection[] } | { ok: false; errors: string[] } {
  const raw: QuantifiedAddOnSelection[] = [];
  for (const id of Object.keys(QUANTIFIED_ADD_ON_CATALOG) as QuantifiedAddOnId[]) {
    const field = formData.get(`quantified_${id}`);
    if (field === null || String(field).trim() === "") continue;
    const quantity = Number(String(field).trim());
    // 0 means "none for this visit" — omit rather than fail positive-integer validation.
    if (quantity === 0) continue;
    raw.push({ id, quantity });
  }
  return validateQuantifiedAddOnSelections(raw.length > 0 ? raw : undefined);
}

/** Read already-persisted this-visit quantified selection from a visit pricing_snapshot. */
export function quantifiedSelectionFromVisitSnapshot(
  pricingSnapshot: unknown
): QuantifiedAddOnSelection[] {
  if (!pricingSnapshot || typeof pricingSnapshot !== "object") return [];
  const snap = pricingSnapshot as { quantifiedAddOns?: unknown };
  if (!Array.isArray(snap.quantifiedAddOns)) return [];
  const validated = validateQuantifiedAddOnSelections(
    snap.quantifiedAddOns.map((entry) => {
      if (!entry || typeof entry !== "object") return entry;
      const row = entry as { id?: unknown; quantity?: unknown };
      return { id: row.id, quantity: row.quantity };
    })
  );
  return validated.ok ? validated.value : [];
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
