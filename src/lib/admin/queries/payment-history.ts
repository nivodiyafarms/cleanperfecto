import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseSchedulingRepository } from "@/lib/scheduling/supabase-scheduling-repository";
import {
  resolvePaymentHistoryEntry,
  type AdminPaymentHistoryEntry,
} from "@/lib/admin/financial-visibility";
import type { ServiceVisitPaymentRow } from "@/lib/scheduling/domain-types";

/**
 * Loads admin Payment History entries for a visit.
 * Current service_visit_payments row first; prior-attempt snapshots from
 * financial_audit_log.metadata.priorPayment (revision resets) appended
 * oldest-first so the latest attempt stays on top.
 */
export async function loadAdminPaymentHistoryForVisit(
  visitId: string
): Promise<AdminPaymentHistoryEntry[]> {
  const schedulingRepo = createSupabaseSchedulingRepository();
  const [payment, pricing] = await Promise.all([
    schedulingRepo.findServiceVisitPaymentByVisitId(visitId),
    schedulingRepo.findServiceVisitPricingByVisitId(visitId),
  ]);

  const amountDue = pricing?.amountDueFromCustomer ?? null;
  const entries: AdminPaymentHistoryEntry[] = [];

  if (payment) {
    entries.push(
      resolvePaymentHistoryEntry({
        paymentMethodType: payment.paymentMethodType,
        status: payment.status,
        paidAt: payment.paidAt,
        createdAt: payment.createdAt,
        approvedAmount: payment.approvedAmount,
        taxAmount: payment.taxAmount,
        tipAmount: payment.tipAmount,
        totalAmount: payment.totalAmount,
        refundedAmount: payment.refundedAmount,
        amountDueFromCustomer: amountDue,
      })
    );
  }

  const prior = await loadPriorPaymentSnapshots(visitId);
  for (const snapshot of prior) {
    entries.push(
      resolvePaymentHistoryEntry({
        paymentMethodType: snapshot.paymentMethodType,
        status: snapshot.status,
        paidAt: snapshot.paidAt,
        createdAt: snapshot.createdAt,
        approvedAmount: snapshot.approvedAmount,
        taxAmount: snapshot.taxAmount,
        tipAmount: snapshot.tipAmount,
        totalAmount: snapshot.totalAmount,
        refundedAmount: snapshot.refundedAmount,
        amountDueFromCustomer: amountDue,
      })
    );
  }

  return entries;
}

async function loadPriorPaymentSnapshots(visitId: string): Promise<ServiceVisitPaymentRow[]> {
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

  const snapshots: ServiceVisitPaymentRow[] = [];
  for (const row of data ?? []) {
    const metadata = row.metadata as Record<string, unknown> | null;
    const prior = metadata?.priorPayment;
    if (!prior || typeof prior !== "object" || Array.isArray(prior)) continue;
    const mapped = mapPriorPaymentSnapshot(prior as Record<string, unknown>);
    if (mapped) snapshots.push(mapped);
  }
  return snapshots;
}

function mapPriorPaymentSnapshot(raw: Record<string, unknown>): ServiceVisitPaymentRow | null {
  if (typeof raw.approvedAmount !== "number" && typeof raw.approved_amount !== "number") {
    return null;
  }
  const approvedAmount =
    typeof raw.approvedAmount === "number" ? raw.approvedAmount : Number(raw.approved_amount);
  if (!Number.isFinite(approvedAmount)) return null;

  return {
    id: typeof raw.id === "string" ? raw.id : "prior",
    serviceVisitId: typeof raw.serviceVisitId === "string" ? raw.serviceVisitId : "",
    serviceVisitPricingId:
      typeof raw.serviceVisitPricingId === "string" ? raw.serviceVisitPricingId : "",
    approvedAmount,
    tipBasisAmount: numOrNull(raw.tipBasisAmount ?? raw.tip_basis_amount),
    tipSelectionType: (raw.tipSelectionType ?? raw.tip_selection_type ?? null) as ServiceVisitPaymentRow["tipSelectionType"],
    tipPercentage: numOrNull(raw.tipPercentage ?? raw.tip_percentage),
    tipAmount: numOrNull(raw.tipAmount ?? raw.tip_amount),
    taxAmount: numOrNull(raw.taxAmount ?? raw.tax_amount),
    totalAmount: numOrNull(raw.totalAmount ?? raw.total_amount),
    tipSelectedAt: dateOrNull(raw.tipSelectedAt ?? raw.tip_selected_at),
    tipConfirmedAt: dateOrNull(raw.tipConfirmedAt ?? raw.tip_confirmed_at),
    taxLocationSnapshot: (raw.taxLocationSnapshot ?? raw.tax_location_snapshot ?? null) as Record<
      string,
      unknown
    > | null,
    currency: typeof raw.currency === "string" ? raw.currency : "usd",
    paymentMethodType: (raw.paymentMethodType ?? raw.payment_method_type ?? null) as ServiceVisitPaymentRow["paymentMethodType"],
    stripeCustomerId: (raw.stripeCustomerId ?? raw.stripe_customer_id ?? null) as string | null,
    stripePaymentMethodId: (raw.stripePaymentMethodId ?? raw.stripe_payment_method_id ?? null) as string | null,
    cardBrand: (raw.cardBrand ?? raw.card_brand ?? null) as string | null,
    cardLast4: (raw.cardLast4 ?? raw.card_last4 ?? null) as string | null,
    stripePaymentIntentId: (raw.stripePaymentIntentId ?? raw.stripe_payment_intent_id ?? null) as string | null,
    stripeTaxCalculationId: (raw.stripeTaxCalculationId ?? raw.stripe_tax_calculation_id ?? null) as string | null,
    taxCalculationExpiresAt: dateOrNull(raw.taxCalculationExpiresAt ?? raw.tax_calculation_expires_at),
    taxTransactionStatus: (raw.taxTransactionStatus ?? raw.tax_transaction_status ?? "not_applicable") as ServiceVisitPaymentRow["taxTransactionStatus"],
    stripeTaxTransactionId: (raw.stripeTaxTransactionId ?? raw.stripe_tax_transaction_id ?? null) as string | null,
    taxTransactionFailureCode: (raw.taxTransactionFailureCode ?? raw.tax_transaction_failure_code ?? null) as string | null,
    taxTransactionFailureMessage: (raw.taxTransactionFailureMessage ??
      raw.tax_transaction_failure_message ??
      null) as string | null,
    taxTransactionLastAttemptAt: dateOrNull(
      raw.taxTransactionLastAttemptAt ?? raw.tax_transaction_last_attempt_at
    ),
    externalPaymentReference: (raw.externalPaymentReference ??
      raw.external_payment_reference ??
      null) as string | null,
    status: String(raw.status ?? "created") as ServiceVisitPaymentRow["status"],
    idempotencyKey: typeof raw.idempotencyKey === "string" ? raw.idempotencyKey : "",
    failureCode: (raw.failureCode ?? raw.failure_code ?? null) as string | null,
    failureMessage: (raw.failureMessage ?? raw.failure_message ?? null) as string | null,
    refundedAmount: typeof raw.refundedAmount === "number" ? raw.refundedAmount : Number(raw.refunded_amount ?? 0) || 0,
    refundedAt: dateOrNull(raw.refundedAt ?? raw.refunded_at),
    paidAt: dateOrNull(raw.paidAt ?? raw.paid_at),
    createdAt: dateOrNull(raw.createdAt ?? raw.created_at) ?? new Date(0),
    updatedAt: dateOrNull(raw.updatedAt ?? raw.updated_at) ?? new Date(0),
  };
}

function numOrNull(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function dateOrNull(value: unknown): Date | null {
  if (value == null) return null;
  if (value instanceof Date) return value;
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
}
