import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseSchedulingRepository } from "@/lib/scheduling/supabase-scheduling-repository";
import {
  buildAdminPaymentHistoryView,
  type AdminPaymentHistoryView,
} from "@/lib/admin/financial-visibility";

export type { AdminPaymentHistoryView };

/**
 * Loads admin Payment History for a visit.
 * Current service_visit_payments row first; prior-attempt snapshots from
 * financial_audit_log.metadata.priorPayment appended. Outstanding balance
 * is resolved once at the visit level — never repeated on historical rows.
 */
export async function loadAdminPaymentHistoryForVisit(
  visitId: string,
  options?: {
    isPrepaidPackage?: boolean;
    packagePaidVerified?: boolean;
  }
): Promise<AdminPaymentHistoryView> {
  const schedulingRepo = createSupabaseSchedulingRepository();
  const [payment, pricing] = await Promise.all([
    schedulingRepo.findServiceVisitPaymentByVisitId(visitId),
    schedulingRepo.findServiceVisitPricingByVisitId(visitId),
  ]);

  const prior = await loadPriorPaymentSnapshots(visitId);

  return buildAdminPaymentHistoryView({
    currentPayment: payment
      ? {
          paymentMethodType: payment.paymentMethodType,
          status: payment.status,
          paidAt: payment.paidAt,
          createdAt: payment.createdAt,
          approvedAmount: payment.approvedAmount,
          taxAmount: payment.taxAmount,
          tipAmount: payment.tipAmount,
          totalAmount: payment.totalAmount,
          refundedAmount: payment.refundedAmount,
          referralCreditAmount: payment.referralCreditAmount ?? null,
        }
      : null,
    priorAttempts: prior,
    isPrepaidPackage: options?.isPrepaidPackage === true,
    packagePaidVerified: options?.packagePaidVerified === true,
    visitPaymentStatus: pricing?.paymentStatus ?? payment?.status ?? null,
    amountDueFromCustomer: pricing?.amountDueFromCustomer ?? null,
    referralCreditAmount: payment?.referralCreditAmount ?? null,
  });
}

async function loadPriorPaymentSnapshots(visitId: string): Promise<
  Array<{
    paymentMethodType: string | null;
    status: string;
    paidAt: Date | string | null;
    createdAt: Date | string | null;
    approvedAmount: number;
    taxAmount: number | null;
    tipAmount: number | null;
    totalAmount: number | null;
    refundedAmount: number;
  }>
> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("financial_audit_log")
    .select("metadata,created_at")
    .eq("service_visit_id", visitId)
    .order("created_at", { ascending: false });

  if (error) {
    // Audit log may be empty or unavailable in some Preview setups — never
    // fail the whole admin page for optional history.
    return [];
  }

  const snapshots: Array<{
    paymentMethodType: string | null;
    status: string;
    paidAt: Date | string | null;
    createdAt: Date | string | null;
    approvedAmount: number;
    taxAmount: number | null;
    tipAmount: number | null;
    totalAmount: number | null;
    refundedAmount: number;
  }> = [];

  for (const row of data ?? []) {
    const metadata = row.metadata as Record<string, unknown> | null;
    const prior = metadata?.priorPayment;
    if (!prior || typeof prior !== "object" || Array.isArray(prior)) continue;
    const mapped = mapPriorPaymentSnapshot(prior as Record<string, unknown>);
    if (mapped) snapshots.push(mapped);
  }
  return snapshots;
}

function mapPriorPaymentSnapshot(raw: Record<string, unknown>): {
  paymentMethodType: string | null;
  status: string;
  paidAt: Date | string | null;
  createdAt: Date | string | null;
  approvedAmount: number;
  taxAmount: number | null;
  tipAmount: number | null;
  totalAmount: number | null;
  refundedAmount: number;
} | null {
  if (typeof raw.approvedAmount !== "number" && typeof raw.approved_amount !== "number") {
    return null;
  }
  const approvedAmount =
    typeof raw.approvedAmount === "number" ? raw.approvedAmount : Number(raw.approved_amount);
  if (!Number.isFinite(approvedAmount)) return null;

  // Never invent Date(0) — leave createdAt null when missing so the UI
  // shows "Date unavailable" instead of a 1969/1970 sentinel.
  return {
    paymentMethodType: (raw.paymentMethodType ?? raw.payment_method_type ?? null) as string | null,
    status: String(raw.status ?? "created"),
    paidAt: dateOrNull(raw.paidAt ?? raw.paid_at),
    createdAt: dateOrNull(raw.createdAt ?? raw.created_at),
    approvedAmount,
    taxAmount: numOrNull(raw.taxAmount ?? raw.tax_amount),
    tipAmount: numOrNull(raw.tipAmount ?? raw.tip_amount),
    totalAmount: numOrNull(raw.totalAmount ?? raw.total_amount),
    refundedAmount:
      typeof raw.refundedAmount === "number" ? raw.refundedAmount : Number(raw.refunded_amount ?? 0) || 0,
  };
}

function numOrNull(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function dateOrNull(value: unknown): Date | null {
  if (value == null) return null;
  if (value instanceof Date) return value.getTime() > 0 ? value : null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime()) || d.getTime() <= 0) return null;
  return d;
}
