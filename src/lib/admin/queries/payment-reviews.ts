import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/admin/require-admin";
import { hasCapability } from "@/lib/admin/rbac/capabilities";
import type { PaymentReviewReasonCode } from "@/lib/booking/payment-review";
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
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** Held checkout attempts, newest first. Independent of booking status, so awaiting_payment bookings appear. */
export async function listAdminPaymentReviews(quoteId?: string): Promise<AdminPaymentReview[]> {
  const admin = await requireAdmin();
  if (!hasCapability(admin.role, "view_payment_reviews")) return [];

  let query = createSupabaseAdminClient()
    .from("payment_attempts")
    .select(
      "id,booking_order_id,mode,amount,currency,review_reason_code,received_amount,received_tax,received_currency,received_at,stripe_payment_intent_id,stripe_setup_intent_id,stripe_checkout_session_id,booking_orders!inner(quote_request_id,status,quote_requests(name))"
    )
    .not("review_required_at", "is", null)
    .order("review_required_at", { ascending: false })
    .limit(200);
  if (quoteId) query = query.eq("booking_orders.quote_request_id", quoteId);

  const { data, error } = await query;
  if (error) throw new Error(`[admin] payment review lookup failed: ${error.message}`);

  return ((data ?? []) as Record<string, unknown>[]).map((row) => {
    const booking = one(row.booking_orders as Record<string, unknown>)!;
    const quote = one(booking.quote_requests as { name: string | null } | null);
    return {
      id: row.id as string,
      quoteId: booking.quote_request_id as string,
      customerName: quote?.name || "Unnamed customer",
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
    };
  });
}
