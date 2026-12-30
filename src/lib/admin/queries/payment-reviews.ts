import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/admin/require-admin";
import { hasCapability } from "@/lib/admin/rbac/capabilities";
import type { PaymentReviewReasonCode, PaymentReviewResolutionType } from "@/lib/booking/payment-review";
import type { PaymentAttemptMode } from "@/lib/booking/types";

export interface AdminPaymentReview {
  id: string;
  quoteId: string;
  customerName: string;
  bookingOrderId: string;
  bookingStatus: string;
  mode: PaymentAttemptMode;
  reasonCode: PaymentReviewReasonCode;
  expectedAmount: number | null;
  expectedCurrency: string;
  receivedAmount: number | null;
  receivedTax: number | null;
  receivedCurrency: string | null;
  receivedAt: string;
  stripeReference: string;
  /** Null while the hold is still unresolved. */
  resolutionType: PaymentReviewResolutionType | null;
  resolvedAt: string | null;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const one = <T,>(v: unknown): T | null => ((Array.isArray(v) ? v[0] : v) ?? null) as T | null;

/**
 * Payment attempts with review evidence, newest first.
 * By default only unresolved holds (blocks checkout). Pass includeResolved to also
 * return historical resolutions for quote detail / audit.
 */
export async function listAdminPaymentReviews(
  quoteId?: string,
  options: { includeResolved?: boolean } = {}
): Promise<AdminPaymentReview[]> {
  const admin = await requireAdmin();
  if (!hasCapability(admin.role, "view_payment_reviews")) return [];

  const supabase = createSupabaseAdminClient();
  let query = supabase
    .from("payment_attempts")
    .select(
      "id,booking_order_id,mode,amount,currency,review_reason_code,received_amount,received_tax,received_currency,received_at,stripe_payment_intent_id,stripe_setup_intent_id,stripe_checkout_session_id,booking_orders!inner(quote_request_id,status),payment_attempt_review_resolutions(resolution_type,resolved_at)"
    )
    .not("review_required_at", "is", null)
    .order("review_required_at", { ascending: false })
    .limit(200);
  if (quoteId) query = query.eq("booking_orders.quote_request_id", quoteId);

  const { data, error } = await query;
  if (error) throw new Error(`[admin] payment review lookup failed: ${error.message}`);

  const rows = (data ?? []) as Record<string, unknown>[];
  if (rows.length === 0) return [];
  const quoteIds = [...new Set(rows.map((row) => one<Record<string, unknown>>(row.booking_orders)!.quote_request_id as string))];
  const quotes = await supabase.from("quote_requests").select("id,name").in("id", quoteIds);
  if (quotes.error) throw new Error(`[admin] payment review quote lookup failed: ${quotes.error.message}`);
  const names = new Map(((quotes.data ?? []) as { id: string; name: string | null }[]).map((q) => [q.id, q.name]));

  const mapped = rows.map((row) => {
    const booking = one<Record<string, unknown>>(row.booking_orders)!;
    const resolution = one<Record<string, unknown>>(row.payment_attempt_review_resolutions);
    return {
      id: row.id as string,
      quoteId: booking.quote_request_id as string,
      customerName: names.get(booking.quote_request_id as string) || "Unnamed customer",
      bookingOrderId: row.booking_order_id as string,
      bookingStatus: booking.status as string,
      mode: row.mode as PaymentAttemptMode,
      reasonCode: row.review_reason_code as PaymentReviewReasonCode,
      expectedAmount: num(row.amount),
      expectedCurrency: row.currency as string,
      receivedAmount: num(row.received_amount),
      receivedTax: num(row.received_tax),
      receivedCurrency: (row.received_currency as string | null) ?? null,
      receivedAt: row.received_at as string,
      stripeReference: (row.stripe_payment_intent_id ?? row.stripe_setup_intent_id ?? row.stripe_checkout_session_id) as string,
      resolutionType: (resolution?.resolution_type as PaymentReviewResolutionType | undefined) ?? null,
      resolvedAt: (resolution?.resolved_at as string | undefined) ?? null,
    };
  });

  if (options.includeResolved) return mapped;
  return mapped.filter((row) => row.resolutionType === null);
}
