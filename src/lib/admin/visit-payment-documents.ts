import type { InvoiceRow, ReceiptRow } from "@/lib/scheduling/domain-types";

/** Visit payment statuses that should surface invoice/receipt document links. */
export const SETTLED_VISIT_PAYMENT_STATUSES = ["paid", "partially_refunded", "refunded"] as const;

export type SettledVisitPaymentStatus = (typeof SETTLED_VISIT_PAYMENT_STATUSES)[number];

export function isSettledVisitPaymentStatus(
  status: string | null | undefined
): status is SettledVisitPaymentStatus {
  return (
    status === "paid" || status === "partially_refunded" || status === "refunded"
  );
}

function timeOf(value: Date | string | null | undefined): number {
  if (value == null) return 0;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

/**
 * Pick the visit invoice for admin Payment links.
 *
 * Matching rules:
 * - Must be sourceType "service_visit" (never a prepaid-package purchase invoice)
 * - Must have serviceVisitId equal to this visit
 * - When several match (e.g. voided + reissued), prefer non-void first, then
 *   newest issueDate, then newest createdAt, then invoiceNumber descending —
 *   a fully deterministic tie-break so the same visit always links the same row.
 */
export function selectVisitInvoiceForPayment(
  invoices: readonly InvoiceRow[],
  serviceVisitId: string
): InvoiceRow | null {
  const matches = invoices.filter(
    (invoice) =>
      invoice.sourceType === "service_visit" && invoice.serviceVisitId === serviceVisitId
  );
  if (matches.length === 0) return null;

  const ranked = [...matches].sort((a, b) => {
    const aVoid = a.paymentStatus === "void" ? 1 : 0;
    const bVoid = b.paymentStatus === "void" ? 1 : 0;
    if (aVoid !== bVoid) return aVoid - bVoid;
    const issueDiff = timeOf(b.issueDate) - timeOf(a.issueDate);
    if (issueDiff !== 0) return issueDiff;
    const createdDiff = timeOf(b.createdAt) - timeOf(a.createdAt);
    if (createdDiff !== 0) return createdDiff;
    return b.invoiceNumber.localeCompare(a.invoiceNumber);
  });

  return ranked[0] ?? null;
}

/**
 * Pick the receipt for this visit payment.
 *
 * Matching rules:
 * - Must be sourceType "visit_payment" (never prepaid-package / fee receipts)
 * - Must have serviceVisitPaymentId equal to this payment id
 * - When several match, newest paymentTimestamp then receiptNumber descending
 */
export function selectVisitReceiptForPayment(
  receipts: readonly ReceiptRow[],
  serviceVisitPaymentId: string
): ReceiptRow | null {
  const matches = receipts.filter(
    (receipt) =>
      receipt.sourceType === "visit_payment" &&
      receipt.serviceVisitPaymentId === serviceVisitPaymentId
  );
  if (matches.length === 0) return null;

  const ranked = [...matches].sort((a, b) => {
    const tsDiff = timeOf(b.paymentTimestamp) - timeOf(a.paymentTimestamp);
    if (tsDiff !== 0) return tsDiff;
    return b.receiptNumber.localeCompare(a.receiptNumber);
  });

  return ranked[0] ?? null;
}

export interface VisitPaymentDocuments {
  invoice: InvoiceRow | null;
  receipt: ReceiptRow | null;
}

export function resolveVisitPaymentDocuments(input: {
  serviceVisitId: string;
  serviceVisitPaymentId: string;
  invoices: readonly InvoiceRow[];
  receipts: readonly ReceiptRow[];
}): VisitPaymentDocuments {
  return {
    invoice: selectVisitInvoiceForPayment(input.invoices, input.serviceVisitId),
    receipt: selectVisitReceiptForPayment(input.receipts, input.serviceVisitPaymentId),
  };
}
