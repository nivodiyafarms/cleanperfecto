"use client";

import { useEffect, useState } from "react";
import { ADD_ON_CATALOG, QUANTIFIED_ADD_ON_CATALOG, SOFA_CLEANING_STEPPER_LABEL } from "@/lib/pricing/add-ons";

const PRICED_ADD_ONS = Object.values(ADD_ON_CATALOG).filter((a) => a.kind !== "manual_quote");
const QUANTIFIED_ADD_ONS = Object.values(QUANTIFIED_ADD_ON_CATALOG);

export interface AgreedQuoteAddOnsPickerDefaults {
  addOnIds?: string[];
  quantified?: Record<string, number>;
  customAddOns?: { label: string; amount: number }[];
}

function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

/**
 * Same add-ons experience as the post-cleaning visit review
 * (/admin/visits/[visitId] → "B. Make adjustments"): priced add-on
 * checkboxes, sofa seats / window quantities, and custom charges
 * ("Other") with a label and a price. Reports the add-on total upward so
 * the parent form can show a live customer total.
 */
export default function AgreedQuoteAddOnsPicker({
  defaults,
  onTotalChange,
}: {
  defaults?: AgreedQuoteAddOnsPickerDefaults;
  onTotalChange?: (total: number) => void;
}) {
  const [checked, setChecked] = useState<Record<string, boolean>>(() => Object.fromEntries((defaults?.addOnIds ?? []).map((id) => [id, true])));
  const [quantities, setQuantities] = useState<Record<string, number>>(() => ({ ...(defaults?.quantified ?? {}) }));
  const [customRows, setCustomRows] = useState<{ label: string; amount: string }[]>(() =>
    (defaults?.customAddOns ?? []).map((c) => ({ label: c.label, amount: c.amount.toFixed(2) }))
  );

  function computeTotal(nextChecked: Record<string, boolean>, nextQuantities: Record<string, number>, nextCustom: { label: string; amount: string }[]): number {
    const effective = { ...nextChecked };
    if (effective["refrigerator_oven_bundle"]) {
      effective["inside_refrigerator"] = false;
      effective["inside_oven"] = false;
    }
    let total = 0;
    for (const addOn of PRICED_ADD_ONS) if (effective[addOn.id]) total += addOn.amount ?? 0;
    for (const addOn of QUANTIFIED_ADD_ONS) total += (nextQuantities[addOn.id] ?? 0) * addOn.perUnitAmount;
    for (const row of nextCustom) {
      const amount = Number(row.amount);
      if (Number.isFinite(amount) && amount > 0) total += amount;
    }
    return Math.round(total * 100) / 100;
  }

  function update(nextChecked = checked, nextQuantities = quantities, nextCustom = customRows) {
    setChecked(nextChecked);
    setQuantities(nextQuantities);
    setCustomRows(nextCustom);
    onTotalChange?.(computeTotal(nextChecked, nextQuantities, nextCustom));
  }

  const addOnsTotal = computeTotal(checked, quantities, customRows);

  useEffect(() => {
    onTotalChange?.(addOnsTotal);
    // Report the starting total (including defaults) once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="rounded-2xl border border-border bg-surface p-6">
      <h2 className="text-sm font-semibold text-foreground">Add-ons / Extras</h2>
      <p className="mt-1 text-xs text-muted">Same add-ons as the visit review. Add-on prices are added on top of the agreed service price.</p>

      <div className="mt-3 flex flex-wrap gap-3">
        {PRICED_ADD_ONS.map((addOn) => (
          <label key={addOn.id} className="flex items-center gap-1.5 text-sm text-foreground">
            <input
              type="checkbox"
              name="addOnIds"
              value={addOn.id}
              checked={Boolean(checked[addOn.id])}
              onChange={(e) => update({ ...checked, [addOn.id]: e.target.checked })}
            />
            {addOn.label} ({money(addOn.amount ?? 0)})
          </label>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap gap-4">
        {QUANTIFIED_ADD_ONS.map((addOn) => (
          <label key={addOn.id} className="flex items-center gap-2 text-sm text-foreground">
            <span>
              {addOn.id === "sofa_cleaning" ? SOFA_CLEANING_STEPPER_LABEL : addOn.label} ({money(addOn.perUnitAmount)}/{addOn.id === "sofa_cleaning" ? "seat" : "window"})
            </span>
            <input
              type="number"
              name={`quantified_${addOn.id}`}
              min={0}
              max={1000}
              step={1}
              value={quantities[addOn.id] ?? 0}
              onChange={(e) => update(checked, { ...quantities, [addOn.id]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
              className="w-20 rounded-lg border border-border px-2 py-1 text-sm"
            />
          </label>
        ))}
      </div>

      <div className="mt-4 rounded-xl border border-border p-3">
        <p className="text-xs font-medium text-muted">Custom add-ons (Other)</p>
        {customRows.map((row, index) => (
          <div key={index} className="mt-2 flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-xs text-muted" htmlFor={`customAddOnLabel-${index}`}>
                Label
              </label>
              <input
                id={`customAddOnLabel-${index}`}
                name="customAddOnLabel"
                type="text"
                value={row.label}
                placeholder="e.g. Extra wall cleaning"
                onChange={(e) => update(checked, quantities, customRows.map((r, i) => (i === index ? { ...r, label: e.target.value } : r)))}
                className="mt-1 rounded-lg border border-border px-2 py-1 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-muted" htmlFor={`customAddOnAmount-${index}`}>
                Price
              </label>
              <div className="mt-1 flex items-center gap-1">
                <span className="text-sm text-muted">$</span>
                <input
                  id={`customAddOnAmount-${index}`}
                  name="customAddOnAmount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={row.amount}
                  onChange={(e) => update(checked, quantities, customRows.map((r, i) => (i === index ? { ...r, amount: e.target.value } : r)))}
                  className="w-24 rounded-lg border border-border px-2 py-1 text-sm"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => update(checked, quantities, customRows.filter((_, i) => i !== index))}
              className="text-xs font-medium text-red-600 hover:underline"
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => update(checked, quantities, [...customRows, { label: "", amount: "" }])}
          className="mt-2 rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-background-alt"
        >
          Add custom add-on
        </button>
      </div>

      <p className="mt-3 text-sm text-foreground">
        Add-ons total: <span className="font-medium">{money(addOnsTotal)}</span>
      </p>
    </section>
  );
}
