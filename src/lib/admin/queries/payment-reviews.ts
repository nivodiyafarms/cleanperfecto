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
  /** Null while the review is unresolved. */
  resolution: { type: PaymentReviewResolutionType; reason: string; resolvedAt: string; refundId: string | null } | null;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const one = <T,>(v: unknown): T | null => ((Array.isArray(v) ? v[0] : v) ?? null) as T | null;

/** Unresolved checkout reviews, newest first. Independent of booking status, so awaiting_payment bookings appear. */
export async function listAdminPaymentReviews(quoteId?: string, { includeResolved = false } = {}): Promise<AdminPaymentReview[]> {
  const admin = await requireAdmin();
  if (!hasCapability(admin.role, "view_payment_reviews")) return [];

  const supabase = createSupabaseAdminClient();
  let query = supabase
    .from("payment_attempts")
    .select(
      "id,booking_order_id,mode,amount,currency,review_reason_code,received_amount,received_tax,received_currency,received_at,stripe_payment_intent_id,stripe_setup_intent_id,stripe_checkout_session_id,booking_orders!inner(quote_request_id,status),payment_attempt_review_resolutions(resolution_type,reason,resolved_at,stripe_refund_id)"
    )
    .not("review_required_at", "is", null)
    .order("review_required_at", { ascending: false })
    .limit(200);
  if (!includeResolved) query = query.is("review_resolved_at", null);
  if (quoteId) query = query.eq("booking_orders.quote_request_id", quoteId);

  const { data, error } = await query;
  if (error) throw new Error(`[admin] payment review lookup failed: ${error.message}`);

  const rows = (data ?? []) as Record<string, unknown>[];
  if (rows.length === 0) return [];
  const quoteIds = [...new Set(rows.map((row) => one<Record<string, unknown>>(row.booking_orders)!.quote_request_id as string))];
  const quotes = await supabase.from("quote_requests").select("id,name").in("id", quoteIds);
  if (quotes.error) throw new Error(`[admin] payment review quote lookup failed: ${quotes.error.message}`);
  const names = new Map(((quotes.data ?? []) as { id: string; name: string | null }[]).map((q) => [q.id, q.name]));

  return rows.map((row) => {
    const booking = one<Record<string, unknown>>(row.booking_orders)!;
    const resolution = one<Record<string, string | null>>(row.payment_attempt_review_resolutions);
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
      resolution: resolution
        ? { type: resolution.resolution_type as PaymentReviewResolutionType, reason: resolution.reason!, resolvedAt: resolution.resolved_at!, refundId: resolution.stripe_refund_id ?? null }
        : null,
    };
  });
}
