import "server-only";

import { createSupabaseInstantQuoteRepository } from "@/lib/instant-quote/supabase-repository";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { CustomerDefaultPaymentMethodPatch, CustomerStripeInfo, BookingRepository } from "./repository";
import type { PaymentReviewReasonCode, PaymentReviewResolutionType } from "./payment-review";
import type {
  BookingOrderRow,
  BookingOrderStatus,
  NewBookingOrderRow,
  NewPaymentAttemptRow,
  NewPrepaidPackageRow,
  PaymentAttemptRow,
  PaymentAttemptStatusPatch,
  QuoteRequestForBookingRow,
  WebhookClaim,
} from "./types";

// Every id column this repository looks up by is a Postgres `uuid`. Passing
// a non-UUID string to .eq() against a uuid column makes Postgres raise
// "invalid input syntax for type uuid" — a genuine query error, not a
// "no rows" result — which a lookup wrapper would otherwise rethrow as an
// unhandled 500. A malformed id can never match any row regardless, so
// rejecting the shape before querying is accurate (not a disguised
// failure): only this early, input-shape check short-circuits to "not
// found"; any other error from a validly-shaped query still throws.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function toBookingOrderRow(row: Record<string, unknown>): BookingOrderRow {
  return {
    id: row.id as string,
    customerId: row.customer_id as string,
    quoteRequestId: row.quote_request_id as string,
    clientRequestId: row.client_request_id as string,
    bookingType: row.booking_type as BookingOrderRow["bookingType"],
    cleaningType: row.cleaning_type as BookingOrderRow["cleaningType"],
    frequency: row.frequency as BookingOrderRow["frequency"],
    visitCount: row.visit_count as number,
    status: row.status as BookingOrderStatus,
    paymentAuthorizationAcceptedAt: (row.payment_authorization_accepted_at as string | null) ?? null,
    pricingVersion: row.pricing_version as string,
    pricingSnapshot: row.pricing_snapshot as BookingOrderRow["pricingSnapshot"],
    calculatedTotal: Number(row.calculated_total),
    displayRangeLower: row.display_range_lower === null ? null : Number(row.display_range_lower),
    displayRangeUpper: row.display_range_upper === null ? null : Number(row.display_range_upper),
    prepaidPackageTotal: row.prepaid_package_total === null ? null : Number(row.prepaid_package_total),
    effectivePricePerVisit: row.effective_price_per_visit === null ? null : Number(row.effective_price_per_visit),
    hasStartingAtPricing: row.has_starting_at_pricing as boolean,
    manualReviewReasons: (row.manual_review_reasons as string[]) ?? [],
    selectedAddOnIds: (row.selected_add_on_ids as BookingOrderRow["selectedAddOnIds"]) ?? [],
    serviceAddressLine1: (row.service_address_line1 as string | null) ?? null,
    serviceAddressLine2: (row.service_address_line2 as string | null) ?? null,
    serviceCity: (row.service_city as string | null) ?? null,
    serviceState: (row.service_state as string | null) ?? null,
    serviceAddressIdentity: (row.service_address_identity as string | null) ?? null,
    requestedDate: (row.requested_date as string | null) ?? null,
    requestedTimeWindow: (row.requested_time_window as BookingOrderRow["requestedTimeWindow"]) ?? null,
    requestedStartTime: (row.requested_start_time as string | null) ?? null,
    cancellationPolicyVersion: (row.cancellation_policy_version as string | null) ?? null,
    paymentAuthorizationTextSnapshot: (row.payment_authorization_text_snapshot as string | null) ?? null,
    consentVersionId: (row.consent_version_id as string | null) ?? null,
    cancellationPolicyTextSnapshot: (row.cancellation_policy_text_snapshot as string | null) ?? null,
    referralCodeId: (row.referral_code_id as string | null) ?? null,
    referralId: (row.referral_id as string | null) ?? null,
    attribution: (row.attribution as BookingOrderRow["attribution"]) ?? null,
  };
}

const optionalNumber = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function toPaymentAttemptRow(row: Record<string, unknown>): Required<PaymentAttemptRow> {
  return {
    id: row.id as string,
    bookingOrderId: row.booking_order_id as string,
    mode: row.mode as PaymentAttemptRow["mode"],
    stripeCheckoutSessionId: (row.stripe_checkout_session_id as string | null) ?? null,
    stripeCustomerId: (row.stripe_customer_id as string | null) ?? null,
    stripeSetupIntentId: (row.stripe_setup_intent_id as string | null) ?? null,
    stripePaymentIntentId: (row.stripe_payment_intent_id as string | null) ?? null,
    amount: row.amount === null ? null : Number(row.amount),
    currency: row.currency as string,
    status: row.status as PaymentAttemptRow["status"],
    paymentMethodType: (row.payment_method_type as PaymentAttemptRow["paymentMethodType"]) ?? null,
    packageSubtotalBeforeAchIncentive:
      row.package_subtotal_before_ach_incentive === null || row.package_subtotal_before_ach_incentive === undefined
        ? null
        : Number(row.package_subtotal_before_ach_incentive),
    achSavingsAmount:
      row.ach_savings_amount === null || row.ach_savings_amount === undefined ? null : Number(row.ach_savings_amount),
    createdAt: (row.created_at as string | null) ?? null,
    reservation: row.checkout_idempotency_key
      ? { idempotencyKey: row.checkout_idempotency_key as string, params: row.checkout_request_params as Record<string, unknown> }
      : null,
    review: row.review_required_at
      ? {
          requiredAt: row.review_required_at as string,
          reasonCode: row.review_reason_code as PaymentReviewReasonCode,
          receivedAmount: optionalNumber(row.received_amount),
          receivedSubtotal: optionalNumber(row.received_subtotal),
          receivedTax: optionalNumber(row.received_tax),
          receivedCurrency: (row.received_currency as string | null) ?? null,
          receivedAt: row.received_at as string,
          receivedStripeCustomerId: (row.received_stripe_customer_id as string | null) ?? null,
          ...(row.review_resolved_at ? { resolvedAt: row.review_resolved_at as string } : {}),
        }
      : null,
  };
}

/**
 * Production Supabase-backed implementation of BookingRepository.
 * Deliberately thin — the two-layer idempotency logic, pricing recompute,
 * and webhook event matrix all live in pure/orchestrator modules that take
 * this repository as an injected dependency and are unit-tested against a
 * fake one instead. First-cleaning-eligibility lookups are delegated to
 * createSupabaseInstantQuoteRepository() rather than reimplemented, so
 * booking uses the exact same trusted service_visits queries as the quote
 * pipeline.
 */
export function createSupabaseBookingRepository(): BookingRepository {
  const supabase = createSupabaseAdminClient();
  const instantQuoteRepo = createSupabaseInstantQuoteRepository();

  return {
    hasCompletedVisitByEmail: instantQuoteRepo.hasCompletedVisitByEmail,
    hasCompletedVisitByPhone: instantQuoteRepo.hasCompletedVisitByPhone,
    hasCompletedVisitByAddress: instantQuoteRepo.hasCompletedVisitByAddress,

    async findQuoteRequestById(id: string): Promise<QuoteRequestForBookingRow | null> {
      const { data, error } = await supabase
        .from("quote_requests")
        .select(
          "id,customer_id,estimate_type,cleaning_type,pricing_snapshot,created_at,email_normalized,phone_normalized,service_address_identity,service_address_line1,service_address_line2,service_city,service_state,referral_code,attribution"
        )
        .eq("id", id)
        .maybeSingle();
      if (error) {
        throw new Error(`[booking] quote_requests lookup failed: ${error.message}`);
      }
      if (!data) {
        return null;
      }
      return {
        id: data.id,
        customerId: data.customer_id,
        estimateType: data.estimate_type,
        cleaningType: data.cleaning_type,
        pricingSnapshot: data.pricing_snapshot,
        createdAt: (data.created_at as string | null) ?? null,
        emailNormalized: data.email_normalized,
        phoneNormalized: data.phone_normalized,
        serviceAddressIdentity: data.service_address_identity,
        serviceAddressLine1: data.service_address_line1,
        serviceAddressLine2: data.service_address_line2,
        serviceCity: data.service_city,
        serviceState: data.service_state,
        referralCode: (data.referral_code as string | null) ?? null,
        attribution: (data.attribution as QuoteRequestForBookingRow["attribution"]) ?? null,
      };
    },

    async getCustomerForStripe(customerId: string): Promise<CustomerStripeInfo | null> {
      const { data, error } = await supabase
        .from("customers")
        .select("id,name,email,phone,stripe_customer_id,stripe_default_payment_method_id,stripe_payment_method_brand,stripe_payment_method_last4")
        .eq("id", customerId)
        .maybeSingle();
      if (error) {
        throw new Error(`[booking] customers lookup failed: ${error.message}`);
      }
      if (!data) {
        return null;
      }
      return {
        id: data.id,
        name: data.name,
        email: data.email,
        phone: data.phone,
        stripeCustomerId: data.stripe_customer_id,
        stripeDefaultPaymentMethodId: data.stripe_default_payment_method_id,
        stripePaymentMethodBrand: data.stripe_payment_method_brand,
        stripePaymentMethodLast4: data.stripe_payment_method_last4,
      };
    },

    async setCustomerStripeId(customerId: string, stripeCustomerId: string): Promise<void> {
      const { error } = await supabase
        .from("customers")
        .update({ stripe_customer_id: stripeCustomerId })
        .eq("id", customerId);
      if (error) {
        throw new Error(`[booking] setting customers.stripe_customer_id failed: ${error.message}`);
      }
    },

    async setCustomerDefaultPaymentMethod(customerId: string, patch: CustomerDefaultPaymentMethodPatch): Promise<void> {
      const { error } = await supabase
        .from("customers")
        .update({
          stripe_default_payment_method_id: patch.stripePaymentMethodId,
          stripe_payment_method_brand: patch.brand,
          stripe_payment_method_last4: patch.last4,
          stripe_payment_method_exp_month: patch.expMonth,
          stripe_payment_method_exp_year: patch.expYear,
        })
        .eq("id", customerId);
      if (error) {
        throw new Error(`[booking] setting customers default payment method failed: ${error.message}`);
      }
    },

    async insertBookingOrder(row: NewBookingOrderRow): Promise<BookingOrderRow> {
      const dbRow = {
        customer_id: row.customerId,
        quote_request_id: row.quoteRequestId,
        client_request_id: row.clientRequestId,
        booking_type: row.bookingType,
        cleaning_type: row.cleaningType,
        frequency: row.frequency,
        visit_count: row.visitCount,
        payment_authorization_accepted_at: row.paymentAuthorizationAcceptedAt,
        pricing_version: row.pricingVersion,
        pricing_snapshot: row.pricingSnapshot,
        calculated_total: row.calculatedTotal,
        display_range_lower: row.displayRangeLower,
        display_range_upper: row.displayRangeUpper,
        prepaid_package_total: row.prepaidPackageTotal,
        effective_price_per_visit: row.effectivePricePerVisit,
        has_starting_at_pricing: row.hasStartingAtPricing,
        manual_review_reasons: row.manualReviewReasons,
        selected_add_on_ids: row.selectedAddOnIds,
        service_address_line1: row.serviceAddressLine1,
        service_address_line2: row.serviceAddressLine2,
        service_city: row.serviceCity,
        service_state: row.serviceState,
        service_address_identity: row.serviceAddressIdentity,
        requested_date: row.requestedDate,
        requested_time_window: row.requestedTimeWindow,
        requested_start_time: row.requestedStartTime,
        cancellation_policy_version: row.cancellationPolicyVersion,
        payment_authorization_text_snapshot: row.paymentAuthorizationTextSnapshot ?? null,
        consent_version_id: row.consentVersionId ?? null,
        cancellation_policy_text_snapshot: row.cancellationPolicyTextSnapshot ?? null,
        referral_code_id: row.referralCodeId ?? null,
        referral_id: row.referralId ?? null,
        attribution: row.attribution ?? null,
      };

      // Insert-or-fetch by client_request_id: `upsert` with
      // ignoreDuplicates performs INSERT ... ON CONFLICT DO NOTHING. When
      // the conflict happens (this exact submission already produced a
      // row), no row comes back from the upsert itself — fetch the
      // existing one instead. Either way, exactly one row is returned and
      // no second booking_orders row is ever created for the same token.
      const { data: inserted, error: insertError } = await supabase
        .from("booking_orders")
        .upsert(dbRow, { onConflict: "client_request_id", ignoreDuplicates: true })
        .select()
        .maybeSingle();
      if (insertError) {
        throw new Error(`[booking] booking_orders insert failed: ${insertError.message}`);
      }
      if (inserted) {
        return toBookingOrderRow(inserted);
      }

      const { data: existing, error: fetchError } = await supabase
        .from("booking_orders")
        .select()
        .eq("client_request_id", row.clientRequestId)
        .single();
      if (fetchError || !existing) {
        throw new Error(`[booking] booking_orders fetch-after-conflict failed: ${fetchError?.message ?? "no row found"}`);
      }
      return toBookingOrderRow(existing);
    },

    async findBookingOrderById(id: string): Promise<BookingOrderRow | null> {
      if (!isValidUuid(id)) return null;
      const { data, error } = await supabase.from("booking_orders").select().eq("id", id).maybeSingle();
      if (error) {
        throw new Error(`[booking] booking_orders lookup failed: ${error.message}`);
      }
      return data ? toBookingOrderRow(data) : null;
    },

    async findBookingOrderByClientRequestId(clientRequestId: string) {
      if (typeof clientRequestId !== "string" || !clientRequestId) return null;
      const { data, error } = await supabase.from("booking_orders").select().eq("client_request_id", clientRequestId).maybeSingle();
      if (error) throw new Error(`[booking] booking_orders lookup by client request failed: ${error.message}`);
      return data ? toBookingOrderRow(data) : null;
    },

    async updateBookingOrderStatus(
      id: string,
      expectedStatus: BookingOrderStatus,
      nextStatus: BookingOrderStatus
    ): Promise<boolean> {
      const { data, error } = await supabase
        .from("booking_orders")
        .update({ status: nextStatus })
        .eq("id", id)
        .eq("status", expectedStatus)
        .select("id");
      if (error) {
        throw new Error(`[booking] booking_orders status update failed: ${error.message}`);
      }
      return (data ?? []).length > 0;
    },

    async findActivePaymentAttempt(bookingOrderId: string) {
      const { data, error } = await supabase
        .from("payment_attempts")
        .select()
        .eq("booking_order_id", bookingOrderId)
        .in("status", ["created", "processing"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) {
        throw new Error(`[booking] payment_attempts active lookup failed: ${error.message}`);
      }
      return data ? toPaymentAttemptRow(data) : null;
    },

    async findCompletedPaymentAttemptForBookingOrder(bookingOrderId: string) {
      const { data, error } = await supabase
        .from("payment_attempts")
        .select()
        .eq("booking_order_id", bookingOrderId)
        .eq("status", "completed")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) {
        throw new Error(`[booking] payment_attempts completed lookup failed: ${error.message}`);
      }
      if (!data) return null;
      const attempt = toPaymentAttemptRow(data);
      if (!attempt.review?.resolvedAt || attempt.stripePaymentIntentId) return attempt;
      // Evidence stays frozen, so a later-found PaymentIntent lives only in the ledger.
      const resolved = await supabase.from("payment_attempt_review_resolutions").select("stripe_payment_intent_id").eq("payment_attempt_id", attempt.id).maybeSingle();
      if (resolved.error) throw new Error(`[booking] payment review resolution lookup failed: ${resolved.error.message}`);
      return { ...attempt, stripePaymentIntentId: (resolved.data?.stripe_payment_intent_id as string | null) ?? null };
    },

    async listPaymentAttemptsForBookingOrder(bookingOrderId: string): Promise<PaymentAttemptRow[]> {
      const { data, error } = await supabase
        .from("payment_attempts")
        .select()
        .eq("booking_order_id", bookingOrderId)
        .order("created_at", { ascending: true });
      if (error) {
        throw new Error(`[booking] payment_attempts list failed: ${error.message}`);
      }
      return (data ?? []).map(toPaymentAttemptRow);
    },

    async listPaymentReviewsForQuote(quoteRequestId: string) {
      const { data, error } = await supabase
        .from("payment_attempts")
        .select("*, booking_orders!inner(quote_request_id)")
        .eq("booking_orders.quote_request_id", quoteRequestId)
        .not("review_required_at", "is", null)
        .is("review_resolved_at", null)
        .order("review_required_at", { ascending: false });
      if (error) throw new Error(`[booking] payment review lookup failed: ${error.message}`);
      return (data ?? []).map(toPaymentAttemptRow);
    },

    async listOpenPaymentAttemptsForQuote(quoteRequestId: string) {
      const { data, error } = await supabase
        .from("payment_attempts")
        .select("*, booking_orders!inner(quote_request_id)")
        .eq("booking_orders.quote_request_id", quoteRequestId)
        .eq("status", "created")
        .not("stripe_checkout_session_id", "is", null)
        .gte("created_at", new Date(Date.now() - 60 * 60_000).toISOString())
        .order("created_at", { ascending: false })
        .limit(5);
      if (error) throw new Error(`[booking] open checkout lookup failed: ${error.message}`);
      return (data ?? []).map(toPaymentAttemptRow);
    },

    async reservePaymentAttempt(row) {
      const { data, error } = await supabase
        .from("payment_attempts")
        .insert({
          booking_order_id: row.bookingOrderId,
          mode: row.mode,
          stripe_checkout_session_id: null,
          stripe_customer_id: row.stripeCustomerId,
          amount: row.amount,
          payment_method_type: row.paymentMethodType,
          package_subtotal_before_ach_incentive: row.packageSubtotalBeforeAchIncentive,
          ach_savings_amount: row.achSavingsAmount,
          checkout_idempotency_key: row.reservation.idempotencyKey,
          checkout_request_params: row.reservation.params,
        })
        .select()
        .single();
      if (error?.message.includes("PAYMENT_REVIEW_REQUIRED")) return { reserved: false, reason: "review_required" };
      if (error?.message.includes("CHECKOUT_ATTEMPT_ACTIVE") || error?.message.includes("payment_attempts_one_live_per_booking_idx")) {
        return { reserved: false, reason: "active_attempt" };
      }
      if (error || !data) throw new Error(`[booking] payment_attempts reservation failed: ${error?.message ?? "no row returned"}`);
      return { reserved: true, attempt: toPaymentAttemptRow(data) };
    },

    async findPaymentAttemptByIdempotencyKey(idempotencyKey: string) {
      const { data, error } = await supabase
        .from("payment_attempts")
        .select()
        .eq("checkout_idempotency_key", idempotencyKey)
        .maybeSingle();
      if (error) throw new Error(`[booking] payment_attempts lookup by key failed: ${error.message}`);
      return data ? toPaymentAttemptRow(data) : null;
    },

    async attachCheckoutSession(attemptId: string, sessionId: string) {
      const { data, error } = await supabase
        .from("payment_attempts")
        .update({ stripe_checkout_session_id: sessionId })
        .eq("id", attemptId)
        .is("stripe_checkout_session_id", null)
        .select()
        .maybeSingle();
      if (error) throw new Error(`[booking] payment_attempts session attach failed: ${error.message}`);
      if (data) return toPaymentAttemptRow(data);
      const current = await supabase.from("payment_attempts").select().eq("id", attemptId).single();
      if (current.error || !current.data) {
        throw new Error(`[booking] payment_attempts reload failed: ${current.error?.message ?? "no row returned"}`);
      }
      return toPaymentAttemptRow(current.data);
    },

    async cancelCheckoutReservation(attemptId: string) {
      const { data, error } = await supabase
        .from("payment_attempts")
        .update({ status: "canceled" })
        .eq("id", attemptId)
        .eq("status", "created")
        .is("stripe_checkout_session_id", null)
        .select("id");
      if (error) throw new Error(`[booking] payment_attempts reservation cancel failed: ${error.message}`);
      return (data ?? []).length > 0;
    },

    async holdPaymentAttemptForReview(attemptId, review, evidence) {
      const { error } = await supabase
        .from("payment_attempts")
        .update({
          status: "processing",
          review_required_at: review.requiredAt,
          review_reason_code: review.reasonCode,
          received_amount: review.receivedAmount,
          received_subtotal: review.receivedSubtotal,
          received_tax: review.receivedTax,
          received_currency: review.receivedCurrency,
          received_at: review.receivedAt,
          received_stripe_customer_id: review.receivedStripeCustomerId,
          ...(evidence.stripeSetupIntentId ? { stripe_setup_intent_id: evidence.stripeSetupIntentId } : {}),
          ...(evidence.stripePaymentIntentId ? { stripe_payment_intent_id: evidence.stripePaymentIntentId } : {}),
        })
        .eq("id", attemptId)
        .is("review_required_at", null)
        .neq("status", "completed");
      if (error) throw new Error(`[booking] payment_attempts review hold failed: ${error.message}`);
    },

    async findPaymentAttemptById(attemptId: string) {
      if (!isValidUuid(attemptId)) return null;
      const { data, error } = await supabase.from("payment_attempts").select().eq("id", attemptId).maybeSingle();
      if (error) throw new Error(`[booking] payment_attempts lookup by id failed: ${error.message}`);
      return data ? toPaymentAttemptRow(data) : null;
    },

    async resolvePaymentAttemptReview(r) {
      const { data, error } = await supabase.rpc("resolve_payment_attempt_review", {
        p_payment_attempt_id: r.paymentAttemptId,
        p_resolution_type: r.resolutionType,
        p_reason: r.reason,
        p_resolved_by_admin_user_id: r.resolvedByAdminUserId,
        p_stripe_payment_intent_id: r.stripePaymentIntentId,
        p_stripe_refund_id: r.stripeRefundId,
        p_stripe_setup_intent_id: r.stripeSetupIntentId,
        p_stripe_status: r.stripeStatus,
        p_verified_amount: r.verifiedAmount,
        p_verified_subtotal: r.verifiedSubtotal,
        p_verified_tax: r.verifiedTax,
        p_verified_currency: r.verifiedCurrency,
      });
      if (error || !data) throw new Error(`[booking] payment review resolution failed: ${error?.message ?? "no id returned"}`);
      return data as string;
    },

    async findPaymentReviewResolution(attemptId: string) {
      const { data, error } = await supabase
        .from("payment_attempt_review_resolutions")
        .select()
        .eq("payment_attempt_id", attemptId)
        .maybeSingle();
      if (error) throw new Error(`[booking] payment review resolution lookup failed: ${error.message}`);
      if (!data) return null;
      const text = (key: string) => (data[key] as string | null) ?? null;
      return {
        id: data.id as string,
        paymentAttemptId: data.payment_attempt_id as string,
        resolutionType: data.resolution_type as PaymentReviewResolutionType,
        reason: data.reason as string,
        resolvedByAdminUserId: data.resolved_by_admin_user_id as string,
        resolvedAt: data.resolved_at as string,
        stripePaymentIntentId: text("stripe_payment_intent_id"),
        stripeRefundId: text("stripe_refund_id"),
        stripeSetupIntentId: text("stripe_setup_intent_id"),
        stripeStatus: data.stripe_status === "succeeded" ? "succeeded" : null,
        verifiedAmount: optionalNumber(data.verified_amount),
        verifiedSubtotal: optionalNumber(data.verified_subtotal),
        verifiedTax: optionalNumber(data.verified_tax),
        verifiedCurrency: text("verified_currency"),
      };
    },

    async insertPaymentAttempt(row: NewPaymentAttemptRow): Promise<PaymentAttemptRow> {
      const { data, error } = await supabase
        .from("payment_attempts")
        .insert({
          booking_order_id: row.bookingOrderId,
          mode: row.mode,
          stripe_checkout_session_id: row.stripeCheckoutSessionId,
          stripe_customer_id: row.stripeCustomerId,
          amount: row.amount,
          payment_method_type: row.paymentMethodType,
          package_subtotal_before_ach_incentive: row.packageSubtotalBeforeAchIncentive,
          ach_savings_amount: row.achSavingsAmount,
        })
        .select()
        .single();
      if (error || !data) {
        throw new Error(`[booking] payment_attempts insert failed: ${error?.message ?? "no row returned"}`);
      }
      return toPaymentAttemptRow(data);
    },

    async findPaymentAttemptBySessionId(sessionId: string) {
      const { data, error } = await supabase
        .from("payment_attempts")
        .select()
        .eq("stripe_checkout_session_id", sessionId)
        .maybeSingle();
      if (error) {
        throw new Error(`[booking] payment_attempts lookup by session id failed: ${error.message}`);
      }
      return data ? toPaymentAttemptRow(data) : null;
    },

    async updatePaymentAttemptBySessionId(sessionId: string, patch: PaymentAttemptStatusPatch): Promise<void> {
      const dbPatch: Record<string, string> = { status: patch.status };
      if (patch.stripeSetupIntentId !== undefined) dbPatch.stripe_setup_intent_id = patch.stripeSetupIntentId;
      if (patch.stripePaymentIntentId !== undefined) dbPatch.stripe_payment_intent_id = patch.stripePaymentIntentId;

      let query = supabase
        .from("payment_attempts")
        .update(dbPatch)
        .eq("stripe_checkout_session_id", sessionId)
        .is("review_required_at", null);
      // Late or duplicate events never regress a settled attempt.
      if (patch.status === "processing" || patch.status === "expired") query = query.eq("status", "created");
      if (patch.status === "failed") query = query.in("status", ["created", "processing"]);
      const { error } = await query;
      if (error) {
        throw new Error(`[booking] payment_attempts status update failed: ${error.message}`);
      }
    },

    async activatePrepaidPackage(row: NewPrepaidPackageRow): Promise<{ inserted: boolean }> {
      const { data, error } = await supabase
        .from("prepaid_packages")
        .upsert(
          {
            customer_id: row.customerId,
            booking_order_id: row.bookingOrderId,
            frequency: row.frequency,
            package_total_paid: row.packageTotalPaid,
            effective_price_per_visit: row.effectivePricePerVisit,
            tax_amount: row.taxAmount,
            total_amount_paid: row.totalAmountPaid,
            stripe_tax_transaction_id: row.stripeTaxTransactionId,
          },
          { onConflict: "booking_order_id", ignoreDuplicates: true }
        )
        .select("id")
        .maybeSingle();
      if (error) {
        throw new Error(`[booking] prepaid_packages activation failed: ${error.message}`);
      }
      return { inserted: Boolean(data) };
    },

    async claimWebhookEvent(stripeEventId: string, eventType: string, payload: unknown): Promise<WebhookClaim> {
      // A single atomic conditional UPDATE server-side — see
      // claim_stripe_webhook_event()'s own comment for why the previous
      // read-then-write here could let two concurrent deliveries both
      // proceed, and why a lease (not just 'processed') is what prevents a
      // crashed worker from stranding the event in 'processing' forever.
      const { data, error } = await supabase
        .rpc("claim_stripe_webhook_event", {
          p_stripe_event_id: stripeEventId,
          p_event_type: eventType,
          p_payload: payload,
        })
        .single();
      if (error) {
        throw new Error(`[booking] claim_stripe_webhook_event failed: ${error.message}`);
      }
      const row = data as { event_row_id: string; should_process: boolean; claim_token: string };
      return { shouldProcess: row.should_process, eventRowId: row.event_row_id, claimToken: row.claim_token };
    },

    async markWebhookEventProcessed(eventRowId: string, claimToken: string): Promise<void> {
      const { error } = await supabase
        .from("stripe_webhook_events")
        .update({ processing_status: "processed", processed_at: new Date().toISOString() })
        .eq("id", eventRowId)
        .eq("processing_claimed_at", claimToken);
      if (error) {
        throw new Error(`[booking] stripe_webhook_events mark-processed failed: ${error.message}`);
      }
    },

    async markWebhookEventFailed(eventRowId: string, reason: string, claimToken: string): Promise<void> {
      const { error } = await supabase
        .from("stripe_webhook_events")
        .update({ processing_status: "failed", failure_reason: reason })
        .eq("id", eventRowId)
        .eq("processing_claimed_at", claimToken);
      if (error) {
        throw new Error(`[booking] stripe_webhook_events mark-failed failed: ${error.message}`);
      }
    },

    async listStuckWebhookEvents(now: Date, leaseSeconds: number, limit: number) {
      const leaseThreshold = new Date(now.getTime() - leaseSeconds * 1000).toISOString();
      const { data, error } = await supabase
        .from("stripe_webhook_events")
        .select("stripe_event_id,event_type,payload")
        .or(`processing_status.eq.failed,and(processing_status.eq.processing,processing_claimed_at.lt.${leaseThreshold})`)
        .order("received_at", { ascending: true })
        .limit(limit);
      if (error) {
        throw new Error(`[booking] stripe_webhook_events stuck-lookup failed: ${error.message}`);
      }
      return (data ?? []).map((row) => ({ stripeEventId: row.stripe_event_id as string, eventType: row.event_type as string, payload: row.payload }));
    },
  };
}
