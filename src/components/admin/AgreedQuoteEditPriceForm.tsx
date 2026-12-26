"use client";

import { useActionState, useState } from "react";
import AgreedQuoteAddOnsPicker, { type AgreedQuoteAddOnsPickerDefaults } from "@/components/admin/AgreedQuoteAddOnsPicker";
import { reviseAgreedQuotePriceAction } from "@/lib/admin/actions/agreed-quote-actions";
import type { ActionResult } from "@/lib/admin/actions/types";

function signedMoney(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return `${rounded < 0 ? "-" : "+"}$${Math.abs(rounded).toFixed(2)}`;
}

/** Edit Price on an existing agreed quote — creates a NEW revision, never overwrites the original. */
export default function AgreedQuoteEditPriceForm({
  invitationId,
  currentTotal,
  defaultBasePrice,
  addOnDefaults,
  legacyIncludedAddOns,
}: {
  invitationId: string;
  currentTotal: number;
  defaultBasePrice: number;
  addOnDefaults?: AgreedQuoteAddOnsPickerDefaults;
  legacyIncludedAddOns?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(reviseAgreedQuotePriceAction, null);
  const [basePrice, setBasePrice] = useState(defaultBasePrice.toFixed(2));
  const [addOnsTotal, setAddOnsTotal] = useState(0);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-background-alt">
        Edit Price
      </button>
    );
  }

  const newTotal = (Number(basePrice) || 0) + addOnsTotal;

  return (
    <form action={formAction} className="mt-4 w-full space-y-4 rounded-2xl border border-border bg-surface p-6" data-testid="agreed-quote-edit-price">
      <input type="hidden" name="invitationId" value={invitationId} />
      <h2 className="text-sm font-semibold text-foreground">Edit price</h2>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-muted">Current agreed price</dt>
          <dd className="font-medium text-foreground">${currentTotal.toFixed(2)}</dd>
        </div>
        <div>
          <dt className="text-muted">Price difference</dt>
          <dd className="font-medium text-foreground" data-testid="agreed-quote-price-difference">
            {signedMoney(newTotal - currentTotal)}
          </dd>
        </div>
      </dl>
      <label className="block text-sm text-foreground">
        Revised agreed price ($)
        <input
          name="revisedPrice"
          type="number"
          min="0.01"
          step="0.01"
          required
          value={basePrice}
          onChange={(e) => setBasePrice(e.target.value)}
          className="mt-1 block w-40 rounded-lg border border-border px-3 py-2 text-sm"
        />
      </label>
      <p className="text-xs text-muted">This is the agreed service price. Selected add-ons and custom add-ons are added on top.</p>
      {legacyIncludedAddOns && legacyIncludedAddOns.length > 0 && (
        <p className="text-xs text-amber-700">
          The original quote listed these add-ons as included in its price: {legacyIncludedAddOns.join(", ")}. Pick any add-ons that should be charged on the revised quote.
        </p>
      )}
      <AgreedQuoteAddOnsPicker defaults={addOnDefaults} onTotalChange={setAddOnsTotal} />
      <p className="text-sm text-foreground">
        New customer total: <span className="font-medium">${newTotal.toFixed(2)}</span>
      </p>
      <label className="block text-sm text-foreground">
        Reason for revision (optional)
        <input name="revisionReason" type="text" maxLength={500} className="mt-1 block w-full rounded-lg border border-border px-3 py-2 text-sm" />
      </label>
      <p className="text-xs text-muted">A new acceptance link will be generated. The original quote will remain in your quote history.</p>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={pending} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60">
          {pending ? "Creating…" : "Create Revised Quote"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-background-alt">
          Cancel
        </button>
      </div>
      {!pending && state && !state.ok && (
        <p className="text-sm text-red-600" role="alert">
          {state.error}
        </p>
      )}
    </form>
  );
}
