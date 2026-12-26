import { ADD_ON_CATALOG, QUANTIFIED_ADD_ON_CATALOG, resolveIndoorAddOnOverlap } from "@/lib/pricing/add-ons";
import { roundToCents } from "@/lib/pricing/money";
import type { AddOnId, QuantifiedAddOnId, QuantifiedAddOnSelection } from "@/lib/pricing/types";

/**
 * Add-ons on admin agreed quotes. Mirrors the post-cleaning visit review
 * ("Final scope — Add-ons / Extras" + "Custom Charges") on
 * /admin/visits/[visitId]: the priced classic add-ons (manual-quote add-ons
 * excluded), the per-unit quantified add-ons (sofa seats / windows), and
 * free-text custom "Other" charges with a label and a price.
 *
 * Stored inside the NEW quote_requests.pricing_snapshot JSONB at insert time
 * under an extra `agreedQuote` key (readers only use `.input` / `.result`),
 * so no schema change is needed and the snapshot stays immutable.
 */
export interface AgreedQuoteCustomAddOn {
  label: string;
  amount: number;
}

export interface AgreedQuoteAddOnLine {
  id: string;
  label: string;
  amount: number;
  quantity?: number;
}

export interface AgreedQuoteSnapshotMeta {
  version: 1;
  /** The admin's negotiated service price before add-ons. */
  baseAgreedPrice: number;
  /** "additive": add-on prices are added on top of baseAgreedPrice. "included": legacy quotes whose add-ons were informational only. */
  addOnPricing: "additive" | "included";
  pricedAddOns: AgreedQuoteAddOnLine[];
  quantifiedAddOns: AgreedQuoteAddOnLine[];
  customAddOns: AgreedQuoteCustomAddOn[];
  addOnsTotal: number;
  revisionReason: string | null;
  parentInvitationId: string | null;
  rootInvitationId: string | null;
}

export const AGREED_QUOTE_PRICED_ADD_ONS = Object.values(ADD_ON_CATALOG).filter((a) => a.kind !== "manual_quote");
export const AGREED_QUOTE_QUANTIFIED_ADD_ONS = Object.values(QUANTIFIED_ADD_ON_CATALOG);

const PRICED_IDS = new Set<string>(AGREED_QUOTE_PRICED_ADD_ONS.map((a) => a.id));
const QUANTIFIED_IDS = new Set<string>(AGREED_QUOTE_QUANTIFIED_ADD_ONS.map((a) => a.id));

export const MAX_CUSTOM_ADD_ONS = 20;
export const MAX_CUSTOM_ADD_ON_LABEL_LENGTH = 120;

export interface AgreedQuoteAddOnSelection {
  addOnIds: AddOnId[];
  quantifiedAddOns: QuantifiedAddOnSelection[];
  customAddOns: AgreedQuoteCustomAddOn[];
}

export function validateAgreedQuoteAddOns(selection: AgreedQuoteAddOnSelection): string[] {
  const errors: string[] = [];
  for (const id of selection.addOnIds) {
    if (!PRICED_IDS.has(id)) errors.push(`Unknown add-on: ${String(id)}.`);
  }
  for (const q of selection.quantifiedAddOns) {
    if (!QUANTIFIED_IDS.has(q.id)) errors.push(`Unknown add-on: ${String(q.id)}.`);
    else if (!Number.isInteger(q.quantity) || q.quantity < 0 || q.quantity > 1000) errors.push("Add-on quantities must be whole numbers between 0 and 1000.");
  }
  if (selection.customAddOns.length > MAX_CUSTOM_ADD_ONS) errors.push(`Add at most ${MAX_CUSTOM_ADD_ONS} custom add-ons.`);
  for (const c of selection.customAddOns) {
    if (!c.label.trim()) errors.push("Each custom add-on needs a label.");
    if (c.label.trim().length > MAX_CUSTOM_ADD_ON_LABEL_LENGTH) errors.push("Custom add-on labels must be 120 characters or fewer.");
    if (!Number.isFinite(c.amount) || c.amount <= 0) errors.push("Each custom add-on needs a price greater than $0.");
  }
  return errors;
}

/** Prices a selection exactly like the visit review: catalog amount per priced add-on, per-unit amount x quantity, plus each custom charge. */
export function priceAgreedQuoteAddOns(selection: AgreedQuoteAddOnSelection): {
  pricedAddOns: AgreedQuoteAddOnLine[];
  quantifiedAddOns: AgreedQuoteAddOnLine[];
  customAddOns: AgreedQuoteCustomAddOn[];
  addOnsTotal: number;
} {
  const ids = resolveIndoorAddOnOverlap(Array.from(new Set(selection.addOnIds))).filter((id) => PRICED_IDS.has(id));
  const pricedAddOns = AGREED_QUOTE_PRICED_ADD_ONS.filter((a) => ids.includes(a.id)).map((a) => ({
    id: a.id,
    label: a.label,
    amount: roundToCents(a.amount ?? 0),
  }));
  const quantifiedAddOns: AgreedQuoteAddOnLine[] = [];
  for (const def of AGREED_QUOTE_QUANTIFIED_ADD_ONS) {
    const sel = selection.quantifiedAddOns.find((q) => q.id === def.id);
    if (sel && sel.quantity > 0) {
      quantifiedAddOns.push({ id: def.id, label: def.label, quantity: sel.quantity, amount: roundToCents(def.perUnitAmount * sel.quantity) });
    }
  }
  const customAddOns = selection.customAddOns.map((c) => ({ label: c.label.trim(), amount: roundToCents(c.amount) }));
  const addOnsTotal = roundToCents(
    [...pricedAddOns, ...quantifiedAddOns].reduce((sum, l) => sum + l.amount, 0) + customAddOns.reduce((sum, c) => sum + c.amount, 0)
  );
  return { pricedAddOns, quantifiedAddOns, customAddOns, addOnsTotal };
}

export function readAgreedQuoteMeta(snapshot: unknown): AgreedQuoteSnapshotMeta | null {
  if (!snapshot || typeof snapshot !== "object") return null;
  const meta = (snapshot as { agreedQuote?: unknown }).agreedQuote;
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Partial<AgreedQuoteSnapshotMeta>;
  if (m.version !== 1) return null;
  return {
    version: 1,
    baseAgreedPrice: Number(m.baseAgreedPrice ?? 0),
    addOnPricing: m.addOnPricing === "included" ? "included" : "additive",
    pricedAddOns: Array.isArray(m.pricedAddOns) ? m.pricedAddOns : [],
    quantifiedAddOns: Array.isArray(m.quantifiedAddOns) ? m.quantifiedAddOns : [],
    customAddOns: Array.isArray(m.customAddOns) ? m.customAddOns : [],
    addOnsTotal: Number(m.addOnsTotal ?? 0),
    revisionReason: m.revisionReason ?? null,
    parentInvitationId: m.parentInvitationId ?? null,
    rootInvitationId: m.rootInvitationId ?? null,
  };
}

/** Human-readable add-on lines for the admin detail page, customer acceptance page, and invitation email. */
export function describeAgreedQuoteAddOns(meta: AgreedQuoteSnapshotMeta | null): { label: string; amount: number | null }[] {
  if (!meta) return [];
  const showAmounts = meta.addOnPricing === "additive";
  return [
    ...meta.pricedAddOns.map((l) => ({ label: l.label, amount: showAmounts ? l.amount : null })),
    ...meta.quantifiedAddOns.map((l) => ({ label: `${l.label} × ${l.quantity ?? 1}`, amount: showAmounts ? l.amount : null })),
    ...meta.customAddOns.map((c) => ({ label: c.label, amount: showAmounts ? c.amount : null })),
  ];
}

export type { QuantifiedAddOnId };
