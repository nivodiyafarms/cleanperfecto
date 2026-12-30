"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/require-admin";
import { assertCapability } from "@/lib/admin/rbac/capabilities";
import { createSupabaseSchedulingRepository } from "@/lib/scheduling/supabase-scheduling-repository";
import { InvalidVisitStateError, LegacyPackageTaxUnknownError } from "@/lib/scheduling/errors";
import { createStripeVisitPaymentGateway } from "@/lib/payments/visit-payment-gateway";
import { recordExternalPayment } from "@/lib/payments/record-external-payment";
import { recordCashOrZellePayment } from "@/lib/payments/record-cash-or-zelle-payment";
import { recordOutsidePayment } from "@/lib/payments/record-outside-payment";
import { isOwnerEquivalent } from "@/lib/admin/rbac/capabilities";
import { createSupabaseBookingRepository } from "@/lib/booking/supabase-booking-repository";
import { collectServiceFeeExternally } from "@/lib/payments/collect-service-fee";
import { refundPrepaidPackage } from "@/lib/payments/refund-prepaid-package";
import { refundVisitPayment } from "@/lib/payments/refund-visit-payment";
import { retryExternalTaxSync } from "@/lib/payments/retry-external-tax-sync";
import { retryTaxReversal } from "@/lib/payments/retry-tax-reversal";
import { actionError, actionOk, type ActionResult } from "./types";

/**
 * Admin "Record External Payment" — the amount is never admin-entered
 * (recordExternalPayment reads only the already-frozen-or-about-to-freeze
 * server-authoritative total); admin only confirms the rail and an
 * optional admin-only reference/note.
 */
export async function recordExternalPaymentAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  // Explicitly operations-permitted: "record a GENUINE external Zelle/Cash
  // receipt ONLY through the existing frozen/system-derived amount flow" —
  // recordExternalPayment() below never accepts an admin-entered amount.
  assertCapability(admin.role, "record_external_payment");
  const repo = createSupabaseSchedulingRepository();
  const gateway = createStripeVisitPaymentGateway();

  const serviceVisitId = String(formData.get("serviceVisitId") ?? "");
  const paymentMethodType = String(formData.get("paymentMethodType") ?? "");
  const externalPaymentReference = String(formData.get("externalPaymentReference") ?? "").trim() || null;
  if (!serviceVisitId || (paymentMethodType !== "zelle" && paymentMethodType !== "cash")) {
    return actionError("Choose Zelle or Cash.");
  }

  try {
    // The payment settlement and its financial-audit actor record commit
    // together, atomically, inside recordExternalPayment ->
    // recordExternalServiceVisitPaymentWithAudit — see that function's
    // doc comment. There is no separate post-hoc audit write here: if the
    // audit half of that single transaction fails, the whole call throws
    // and the payment is never left settled without one.
    await recordExternalPayment(repo, gateway, {
      serviceVisitId,
      paymentMethodType,
      externalPaymentReference,
      actorAdminUserId: admin.adminUserId,
      actorRole: admin.role,
    });
  } catch (error) {
    if (error instanceof InvalidVisitStateError) return actionError(error.message);
    throw error;
  }

  revalidatePath("/admin");
  return actionOk("Payment recorded.");
}

/**
 * Admin "Record Cash/Zelle Payment Received" — Feature 1's direct,
 * self-contained recording form (never dependent on the customer ever
 * visiting /my/payments). Same capability as recordExternalPaymentAction
 * (record_external_payment, operations-permitted): this still only ever
 * settles through the existing audited recordExternalPayment flow — the
 * admin's tip figure and double-entry total confirmation are validated
 * against the server-authoritative total before anything is recorded, see
 * record-cash-or-zelle-payment.ts.
 */
export async function recordCashOrZellePaymentAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  assertCapability(admin.role, "record_external_payment");
  const repo = createSupabaseSchedulingRepository();
  const gateway = createStripeVisitPaymentGateway();

  const serviceVisitId = String(formData.get("serviceVisitId") ?? "");
  const paymentMethodType = String(formData.get("paymentMethodType") ?? "");
  const tipAmount = Number(formData.get("tipAmount") ?? "");
  const totalReceivedConfirmation = Number(formData.get("totalReceivedConfirmation") ?? "");
  const externalPaymentReference = String(formData.get("externalPaymentReference") ?? "").trim() || null;
  if (!serviceVisitId || (paymentMethodType !== "zelle" && paymentMethodType !== "cash")) {
    return actionError("Choose Zelle or Cash.");
  }
  if (!Number.isFinite(tipAmount) || tipAmount < 0) {
    return actionError("Enter a valid tip amount (zero or more).");
  }
  if (!Number.isFinite(totalReceivedConfirmation) || totalReceivedConfirmation < 0) {
    return actionError("Enter a valid total received amount.");
  }

  try {
    await recordCashOrZellePayment(repo, gateway, {
      serviceVisitId,
      paymentMethodType,
      tipAmount,
      totalReceivedConfirmation,
      externalPaymentReference,
      actorAdminUserId: admin.adminUserId,
      actorRole: admin.role,
    });
  } catch (error) {
    if (error instanceof InvalidVisitStateError) return actionError(error.message);
    throw error;
  }

  revalidatePath("/admin");
  return actionOk("Payment recorded.");
}

/**
 * CP-24 — Owner-only "Record Outside Payment". Never charges Stripe and
 * never enqueues customer emails/texts/reminders/review requests. Distinct
 * from recordCashOrZellePaymentAction (operations-permitted, post-completion,
 * Stripe Tax). Operations admins are refused here even on a direct call.
 */
export async function recordOutsidePaymentAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  assertCapability(admin.role, "record_outside_payment");
  if (!isOwnerEquivalent(admin.role)) {
    return actionError("Only an owner admin can record an outside payment.");
  }

  const repo = createSupabaseSchedulingRepository();
  const bookingRepo = createSupabaseBookingRepository();

  const serviceVisitId = String(formData.get("serviceVisitId") ?? "");
  const paymentMethodType = String(formData.get("paymentMethodType") ?? "");
  const serviceAmount = Number(formData.get("serviceAmount") ?? "");
  const taxAmount = Number(formData.get("taxAmount") ?? "");
  const tipAmount = Number(formData.get("tipAmount") ?? "0");
  const totalReceived = Number(formData.get("totalReceived") ?? "");
  const paymentReceivedOn = String(formData.get("paymentReceivedOn") ?? "");
  const externalPaymentReference = String(formData.get("externalPaymentReference") ?? "").trim() || null;
  const privateNote = String(formData.get("privateNote") ?? "").trim() || null;
  const taxManualReason = String(formData.get("taxManualReason") ?? "").trim() || null;
  const confirmCompleted = String(formData.get("confirmCompleted") ?? "") === "on" || String(formData.get("confirmCompleted") ?? "") === "true";
  const confirmReceived = String(formData.get("confirmReceived") ?? "") === "on" || String(formData.get("confirmReceived") ?? "") === "true";

  if (!serviceVisitId || (paymentMethodType !== "zelle" && paymentMethodType !== "cash")) {
    return actionError("Choose Zelle or Cash.");
  }

  try {
    const visit = await repo.findServiceVisitById(serviceVisitId);
    if (!visit) return actionError("Visit not found.");
    const booking = visit.bookingOrderId ? await bookingRepo.findBookingOrderById(visit.bookingOrderId) : null;

    const result = await recordOutsidePayment(repo, {
      serviceVisitId,
      paymentMethodType,
      serviceAmount,
      taxAmount,
      tipAmount,
      totalReceived,
      paymentReceivedOn,
      externalPaymentReference,
      privateNote,
      taxManualReason,
      confirmCompleted,
      confirmReceived,
      actorAdminUserId: admin.adminUserId,
      actorRole: admin.role,
      isOwner: true,
      booking: booking
        ? {
            calculatedTotal: booking.calculatedTotal,
            bookingType: booking.bookingType,
            frequency: booking.frequency,
            status: booking.status,
          }
        : null,
    });

    revalidatePath("/admin");
    revalidatePath(`/admin/visits/${serviceVisitId}`);
    if (result.alreadyRecorded) return actionOk("Outside payment was already recorded.");
    if (result.documentsStatus === "issued") {
      return actionOk("Outside payment recorded. Customer notifications suppressed. Invoice and receipt issued.");
    }
    if (result.documentsStatus === "failed") {
      return actionOk(
        "Outside payment recorded. Customer notifications suppressed. Invoice/receipt were not issued — review document status on this visit."
      );
    }
    return actionOk(
      "Outside payment recorded. Customer notifications suppressed. Invoice/receipt not issued yet."
    );
  } catch (error) {
    if (error instanceof InvalidVisitStateError) return actionError(error.message);
    throw error;
  }
}

/**
 * Admin "Retry Tax Sync" — only ever retries the missing Stripe Tax
 * Transaction, never the payment fact itself.
 *
 * Phase 2 RBAC classification: AMBIGUOUS, left as any-admin (unchanged)
 * rather than restricted. This is mechanical reconciliation with no
 * discretion — it can never alter the frozen payment amount, and
 * retryExternalTaxSync fails closed (never silently reconciles) on any
 * mismatch — so it doesn't clearly match either "routine operational
 * action" or the "privileged reconciliation" the spec reserves for
 * owner_admin. Per instruction, an ambiguous case is preserved as-is and
 * classified here rather than given an arbitrary new restriction.
 */
export async function retryTaxSyncAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const repo = createSupabaseSchedulingRepository();
  const gateway = createStripeVisitPaymentGateway();

  const serviceVisitPaymentId = String(formData.get("serviceVisitPaymentId") ?? "");
  if (!serviceVisitPaymentId) return actionError("Missing payment id.");

  try {
    await retryExternalTaxSync(repo, gateway, serviceVisitPaymentId);
  } catch (error) {
    if (error instanceof InvalidVisitStateError) return actionError(error.message);
    throw error;
  }

  revalidatePath("/admin");
  return actionOk("Tax sync retried.");
}

/**
 * Admin "Issue Refund" — owner-only (a refund is a financial waiver/
 * correction in the same category as fee waivers, never operations —
 * see AdminCapability's "issue_refund"). The Stripe refund call and the
 * local financial-audit-attributed state transition both happen inside
 * refundVisitPayment; the admin only supplies the amount (full or
 * partial, admin-entered here since — unlike recordExternalPayment's
 * frozen/system-derived amount — a refund amount is inherently a
 * judgment call the admin makes) and a reason.
 */
export async function refundPaymentAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  assertCapability(admin.role, "issue_refund");
  const repo = createSupabaseSchedulingRepository();
  const gateway = createStripeVisitPaymentGateway();

  const serviceVisitId = String(formData.get("serviceVisitId") ?? "");
  const refundAmount = Number(formData.get("refundAmount") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!serviceVisitId) return actionError("Missing visit id.");
  if (!Number.isFinite(refundAmount) || refundAmount <= 0) return actionError("Enter a valid refund amount greater than $0.");
  if (!reason) return actionError("A reason is required for a refund.");

  try {
    await refundVisitPayment(repo, gateway, {
      serviceVisitId,
      refundAmount,
      reason,
      actorAdminUserId: admin.adminUserId,
      actorRole: admin.role,
    });
  } catch (error) {
    if (error instanceof InvalidVisitStateError) return actionError(error.message);
    throw error;
  }

  revalidatePath("/admin");
  return actionOk("Refund issued.");
}

/**
 * Admin "Cancel Prepaid Package (Refund Unused Credits)" — owner-only,
 * same capability as the per-visit refund above. The refund amount is
 * never admin-entered: it is entirely computed by refundPrepaidPackage
 * from the immutable original package_total_paid snapshot per the
 * finalized cancellation policy, so there is no amount field to trust or
 * validate here — only the target package id and a reason.
 */
export async function refundPrepaidPackageAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  assertCapability(admin.role, "issue_refund");
  const schedulingRepo = createSupabaseSchedulingRepository();
  const bookingRepo = createSupabaseBookingRepository();
  const gateway = createStripeVisitPaymentGateway();

  const prepaidPackageId = String(formData.get("prepaidPackageId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!prepaidPackageId) return actionError("Missing package id.");
  if (!reason) return actionError("A reason is required for a package cancellation.");

  try {
    const { refundAmount, refundTaxAmount } = await refundPrepaidPackage(schedulingRepo, bookingRepo, gateway, {
      prepaidPackageId,
      reason,
      actorAdminUserId: admin.adminUserId,
      actorRole: admin.role,
    });
    revalidatePath("/admin");
    const totalRefund = refundAmount + refundTaxAmount;
    return actionOk(
      totalRefund > 0
        ? `Package cancelled. $${refundAmount.toFixed(2)} principal + $${refundTaxAmount.toFixed(2)} tax ($${totalRefund.toFixed(2)} total) refunded.`
        : "Package cancelled. No unused credits remained to refund."
    );
  } catch (error) {
    if (error instanceof InvalidVisitStateError || error instanceof LegacyPackageTaxUnknownError) return actionError(error.message);
    throw error;
  }
}

/**
 * Admin "Retry Tax Reversal" — Phase F.1. Owner-only (same capability as
 * issuing the refund itself — this action exists entirely to finish
 * reconciling an already-issued refund's Stripe Tax bookkeeping, never to
 * move money). Idempotent: retrying an already-succeeded reconciliation
 * is a safe no-op (see retryTaxReversal / attemptTaxReversal).
 */
export async function retryTaxReversalAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  assertCapability(admin.role, "issue_refund");
  const repo = createSupabaseSchedulingRepository();
  const gateway = createStripeVisitPaymentGateway();

  const reconciliationId = String(formData.get("reconciliationId") ?? "");
  if (!reconciliationId) return actionError("Missing reconciliation id.");

  try {
    const result = await retryTaxReversal(repo, gateway, {
      reconciliationId,
      actorAdminUserId: admin.adminUserId,
      actorRole: admin.role,
    });
    revalidatePath("/admin");
    if (result.status === "succeeded") return actionOk("Tax reversal reconciled.");
    return actionError(`Tax reversal still failing: ${result.failureMessage ?? "unknown error"}`);
  } catch (error) {
    if (error instanceof InvalidVisitStateError) return actionError(error.message);
    throw error;
  }
}

/**
 * Admin "Record Fee Collection" — Phase H. Same capability as recording an
 * external visit payment (record_external_payment, operations-permitted):
 * this is a routine "confirm an already-happened external settlement"
 * action, never a judgment call like waiving a fee, and never an
 * admin-entered amount — the fee's own frozen amount is always what gets
 * collected.
 */
export async function collectServiceFeeAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  assertCapability(admin.role, "record_external_payment");
  const repo = createSupabaseSchedulingRepository();

  const feeAssessmentId = String(formData.get("feeAssessmentId") ?? "");
  const collectionMethod = String(formData.get("collectionMethod") ?? "");
  const externalPaymentReference = String(formData.get("externalPaymentReference") ?? "").trim() || null;
  if (!feeAssessmentId || (collectionMethod !== "zelle" && collectionMethod !== "cash")) {
    return actionError("Choose Zelle or Cash.");
  }

  try {
    await collectServiceFeeExternally(repo, {
      feeAssessmentId,
      collectionMethod,
      externalPaymentReference,
      actorAdminUserId: admin.adminUserId,
      actorRole: admin.role,
    });
  } catch (error) {
    if (error instanceof InvalidVisitStateError) return actionError(error.message);
    throw error;
  }

  revalidatePath("/admin");
  return actionOk("Fee collection recorded.");
}
