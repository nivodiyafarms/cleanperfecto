"use client";

import { useMemo, useState } from "react";
import ActionForm from "@/components/admin/ActionForm";
import { recordOutsidePaymentAction } from "@/lib/admin/actions/payment-actions";

function formatMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

function dollarsToCents(value: string): number | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

/**
 * CP-24 owner-only Record Outside Payment form — phone-first (375/390).
 * Service amount is read-only. Live reconciliation is client-side UX only;
 * the server recomputes and refuses any mismatch. Never charges Stripe and
 * never sends customer notifications.
 */
export default function RecordOutsidePaymentForm({
  serviceVisitId,
  customerName,
  serviceLabel,
  serviceAmount,
  needsCompletionConfirmation,
  defaultTaxAmount = 0,
}: {
  serviceVisitId: string;
  customerName: string;
  serviceLabel: string;
  serviceAmount: number;
  needsCompletionConfirmation: boolean;
  defaultTaxAmount?: number;
}) {
  const [taxAmount, setTaxAmount] = useState(defaultTaxAmount.toFixed(2));
  const [tipAmount, setTipAmount] = useState("0.00");
  const [totalReceived, setTotalReceived] = useState((serviceAmount + defaultTaxAmount).toFixed(2));
  const [confirmCompleted, setConfirmCompleted] = useState(false);
  const [confirmReceived, setConfirmReceived] = useState(false);

  const reconciliation = useMemo(() => {
    const serviceCents = Math.round(serviceAmount * 100);
    const taxCents = dollarsToCents(taxAmount);
    const tipCents = dollarsToCents(tipAmount);
    const totalCents = dollarsToCents(totalReceived);
    if (taxCents == null || tipCents == null || totalCents == null || taxCents < 0 || tipCents < 0 || totalCents < 0) {
      return { ok: false, expectedCents: null as number | null, remainingCents: null as number | null };
    }
    const expectedCents = serviceCents + taxCents + tipCents;
    return {
      ok: expectedCents === totalCents,
      expectedCents,
      remainingCents: totalCents - expectedCents,
    };
  }, [serviceAmount, taxAmount, tipAmount, totalReceived]);

  const canSubmit =
    reconciliation.ok &&
    confirmReceived &&
    (!needsCompletionConfirmation || confirmCompleted);

  return (
    <ActionForm action={recordOutsidePaymentAction} className="mt-3 space-y-3 rounded-xl border border-border bg-background-alt/40 p-3 sm:p-4">
      <input type="hidden" name="serviceVisitId" value={serviceVisitId} />
      <input type="hidden" name="serviceAmount" value={serviceAmount.toFixed(2)} />

      <div>
        <h3 className="text-sm font-semibold text-foreground">Record Outside Payment</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          No payment will be charged. No customer emails, texts, payment reminders or review requests will be sent.
        </p>
      </div>

      <dl className="grid grid-cols-1 gap-2 text-sm">
        <div>
          <dt className="text-xs text-muted">Customer</dt>
          <dd className="font-medium text-foreground break-words">{customerName}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Service</dt>
          <dd className="text-foreground break-words">{serviceLabel}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Service amount</dt>
          <dd className="font-semibold text-foreground">{formatMoney(serviceAmount)}</dd>
        </div>
      </dl>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-xs text-muted" htmlFor={`${serviceVisitId}-outside-method`}>
            Method
          </label>
          <select
            id={`${serviceVisitId}-outside-method`}
            name="paymentMethodType"
            required
            className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
          >
            <option value="zelle">Zelle</option>
            <option value="cash">Cash</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-muted" htmlFor={`${serviceVisitId}-outside-date`}>
            Date received (America/Chicago)
          </label>
          <input
            id={`${serviceVisitId}-outside-date`}
            name="paymentReceivedOn"
            type="date"
            required
            className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-muted" htmlFor={`${serviceVisitId}-outside-tax`}>
            Tax collected
          </label>
          <div className="mt-1 flex items-center gap-1">
            <span className="text-sm text-muted">$</span>
            <input
              id={`${serviceVisitId}-outside-tax`}
              name="taxAmount"
              type="number"
              min="0"
              step="0.01"
              required
              value={taxAmount}
              onChange={(e) => setTaxAmount(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface px-2 py-2 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs text-muted" htmlFor={`${serviceVisitId}-outside-tip`}>
            Tip
          </label>
          <div className="mt-1 flex items-center gap-1">
            <span className="text-sm text-muted">$</span>
            <input
              id={`${serviceVisitId}-outside-tip`}
              name="tipAmount"
              type="number"
              min="0"
              step="0.01"
              required
              value={tipAmount}
              onChange={(e) => setTipAmount(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface px-2 py-2 text-sm"
            />
          </div>
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs text-muted" htmlFor={`${serviceVisitId}-outside-total`}>
            Total received
          </label>
          <div className="mt-1 flex items-center gap-1">
            <span className="text-sm text-muted">$</span>
            <input
              id={`${serviceVisitId}-outside-total`}
              name="totalReceived"
              type="number"
              min="0"
              step="0.01"
              required
              value={totalReceived}
              onChange={(e) => setTotalReceived(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface px-2 py-2 text-sm"
            />
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs">
        <div className="flex flex-wrap justify-between gap-2 text-foreground">
          <span>Service + tax + tip</span>
          <span className="font-semibold">
            {reconciliation.expectedCents == null ? "—" : formatMoney(reconciliation.expectedCents / 100)}
          </span>
        </div>
        <div className="mt-1 flex flex-wrap justify-between gap-2">
          <span className="text-muted">Remaining balance</span>
          <span className={reconciliation.ok ? "font-semibold text-emerald-700" : "font-semibold text-red-700"}>
            {reconciliation.remainingCents == null ? "—" : formatMoney(Math.abs(reconciliation.remainingCents) / 100)}
            {reconciliation.ok ? " (must be $0.00)" : " — amounts must match exactly"}
          </span>
        </div>
      </div>

      <div>
        <label className="block text-xs text-muted" htmlFor={`${serviceVisitId}-outside-ref`}>
          Reference (optional)
        </label>
        <input
          id={`${serviceVisitId}-outside-ref`}
          name="externalPaymentReference"
          type="text"
          className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs text-muted" htmlFor={`${serviceVisitId}-outside-note`}>
          Private note (optional, admin-only)
        </label>
        <textarea
          id={`${serviceVisitId}-outside-note`}
          name="privateNote"
          rows={2}
          className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs text-muted" htmlFor={`${serviceVisitId}-outside-tax-reason`}>
          Tax difference reason (required only if tax differs from a saved calculation)
        </label>
        <input
          id={`${serviceVisitId}-outside-tax-reason`}
          name="taxManualReason"
          type="text"
          className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
        />
      </div>

      {needsCompletionConfirmation && (
        <label className="flex items-start gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            name="confirmCompleted"
            checked={confirmCompleted}
            onChange={(e) => setConfirmCompleted(e.target.checked)}
            className="mt-1"
          />
          <span>I confirm this cleaning was completed.</span>
        </label>
      )}

      <label className="flex items-start gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          name="confirmReceived"
          checked={confirmReceived}
          onChange={(e) => setConfirmReceived(e.target.checked)}
          className="mt-1"
          required
        />
        <span>I confirm that I have already received this payment.</span>
      </label>

      <button
        type="submit"
        disabled={!canSubmit}
        className="w-full rounded-lg bg-foreground px-3 py-2.5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
      >
        {needsCompletionConfirmation ? "Record Payment & Complete Cleaning" : "Record Payment"}
      </button>
    </ActionForm>
  );
}
