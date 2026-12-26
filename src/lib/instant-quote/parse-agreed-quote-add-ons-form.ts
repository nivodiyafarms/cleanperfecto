import type { AddOnId, QuantifiedAddOnSelection } from "@/lib/pricing/types";
import { AGREED_QUOTE_QUANTIFIED_ADD_ONS, type AgreedQuoteCustomAddOn } from "./agreed-quote-addons";

/**
 * Reads the visit-review style add-on fields from an admin form:
 * - `addOnIds` checkboxes
 * - `quantified_<id>` quantity inputs
 * - repeated `customAddOnLabel` / `customAddOnAmount` pairs (blank rows ignored)
 */
export function parseAgreedQuoteAddOnsForm(formData: FormData): {
  addOnIds: AddOnId[];
  quantifiedAddOns: QuantifiedAddOnSelection[];
  customAddOns: AgreedQuoteCustomAddOn[];
} {
  const addOnIds = formData.getAll("addOnIds").map(String).filter(Boolean) as AddOnId[];
  const quantifiedAddOns: QuantifiedAddOnSelection[] = [];
  for (const def of AGREED_QUOTE_QUANTIFIED_ADD_ONS) {
    const raw = formData.get(`quantified_${def.id}`);
    const quantity = raw === null || String(raw).trim() === "" ? 0 : Number(String(raw));
    if (quantity !== 0) quantifiedAddOns.push({ id: def.id, quantity });
  }
  const labels = formData.getAll("customAddOnLabel").map((v) => String(v).trim());
  const amounts = formData.getAll("customAddOnAmount").map((v) => String(v).trim());
  const customAddOns: AgreedQuoteCustomAddOn[] = [];
  for (let i = 0; i < Math.max(labels.length, amounts.length); i++) {
    const label = labels[i] ?? "";
    const amount = amounts[i] ?? "";
    if (!label && !amount) continue;
    customAddOns.push({ label, amount: amount === "" ? Number.NaN : Number(amount) });
  }
  return { addOnIds, quantifiedAddOns, customAddOns };
}
