import { formatInstant, formatMoney } from "@/lib/admin/format";
import type { AdminPaymentHistoryEntry } from "@/lib/admin/financial-visibility";

interface PaymentHistoryProps {
  entries: AdminPaymentHistoryEntry[];
  /** Start collapsed (default true). */
  defaultOpen?: boolean;
}

/**
 * Collapsible admin-only Payment History.
 * Display-only — never invents outstanding balances from refunds.
 */
export function PaymentHistory({ entries, defaultOpen = false }: PaymentHistoryProps) {
  if (entries.length === 0) {
    return (
      <details className="mt-6 rounded-2xl border border-border bg-surface p-4 sm:p-5" open={defaultOpen}>
        <summary className="cursor-pointer text-base font-semibold text-foreground">Payment History</summary>
        <p className="mt-3 text-sm text-muted">No payments recorded for this visit yet.</p>
      </details>
    );
  }

  return (
    <details className="mt-6 rounded-2xl border border-border bg-surface p-4 sm:p-5" open={defaultOpen}>
      <summary className="cursor-pointer text-base font-semibold text-foreground">
        Payment History
        <span className="ml-2 text-sm font-normal text-muted">
          ({entries.length} {entries.length === 1 ? "entry" : "entries"})
        </span>
      </summary>

      <ul className="mt-4 space-y-4">
        {entries.map((entry, index) => (
          <li key={`${entry.paymentStatus}-${entry.paymentDate ?? "none"}-${index}`} className="rounded-xl bg-background-alt p-3">
            <p className="text-xs font-medium text-muted">Payment details</p>
            <dl className="mt-2 space-y-1 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="text-muted">Payment method</dt>
                <dd className="text-foreground">{entry.paymentMethod}</dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="text-muted">Payment status</dt>
                <dd className="text-foreground">{entry.paymentStatus}</dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="text-muted">Payment date</dt>
                <dd className="text-foreground">
                  {entry.paymentDate ? formatInstant(entry.paymentDate) : "—"}
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="text-muted">Service amount</dt>
                <dd className="text-foreground">{formatMoney(entry.serviceAmount)}</dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="text-muted">Tax</dt>
                <dd className="text-foreground">
                  {entry.taxAmount != null ? formatMoney(entry.taxAmount) : "—"}
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="text-muted">Tip</dt>
                <dd className="text-foreground">
                  {entry.tipAmount != null ? formatMoney(entry.tipAmount) : "—"}
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="text-muted">Amount refunded</dt>
                <dd className="text-foreground">{formatMoney(entry.amountRefunded)}</dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="font-medium text-foreground">Net received</dt>
                <dd className="font-semibold text-foreground">{formatMoney(entry.netReceived)}</dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="text-muted">Outstanding balance</dt>
                <dd className="text-foreground">{formatMoney(entry.outstandingBalance)}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </details>
  );
}
