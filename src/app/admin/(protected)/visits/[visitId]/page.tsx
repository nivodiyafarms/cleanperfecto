import { notFound } from "next/navigation";
import Link from "next/link";
import ActionForm from "@/components/admin/ActionForm";
import StatusBadge from "@/components/admin/StatusBadge";
import { CANCELLATION_POLICY_TIERS } from "@/lib/booking/cancellation-policy";
import { listCleaners } from "@/lib/admin/queries/cleaners";
import { findServiceVisitDetail, listServiceFeeAssessments, listServiceVisitEvents } from "@/lib/admin/queries/service-visits";
import { resolveDurationInputForVisit } from "@/lib/admin/queries/visit-scope";
import {
  resolveBookingSummaryForVisit,
  resolveFinalScopeBaselineDisplay,
  getCleaningTypeLabel,
} from "@/lib/admin/queries/booking-summary";
import { cancelVisitAction, completeVisitAction, markWorkFinishedAction, reassignCleanersAction, rescheduleVisitAction, waiveFeeAction } from "@/lib/admin/actions/schedule-actions";
import { confirmVisitPricingAction, editRecurringCadenceAction, editRecurringVisitDateAction } from "@/lib/admin/actions/recurring-actions";
import {
  addCustomChargeAction,
  addCustomDiscountAction,
  finalizeAndSendAction,
  removeCustomChargeAction,
  removeCustomDiscountAction,
  resendFinalTotalLinkAction,
  startVisitPricingRevisionAction,
  updateFinalScopeAction,
} from "@/lib/admin/actions/finalize-send-actions";
import { retryNotificationAction } from "@/lib/admin/actions/notification-actions";
import { resendConsentRequestAction, retrySignedConsentDocumentAction, setReviewRequestSuppressedAction } from "@/lib/admin/actions/consent-actions";
import { collectServiceFeeAction, recordExternalPaymentAction, refundPaymentAction, retryTaxReversalAction, retryTaxSyncAction } from "@/lib/admin/actions/payment-actions";
import { buildBookingAuthorizationEvidence } from "@/lib/admin/booking-authorization-evidence";
import { formatInstant, formatMoney, localDateOf, localTimeOf } from "@/lib/admin/format";
import { hasCapability, isOwnerEquivalent } from "@/lib/admin/rbac/capabilities";
import { requireAdmin } from "@/lib/admin/require-admin";
import { computeVisitProgressStatus, formatVisitProgressStatusLabel } from "@/lib/admin/visit-progress-status";
import {
  isSettledVisitPaymentStatus,
  resolveVisitPaymentDocuments,
} from "@/lib/admin/visit-payment-documents";
import { computeVisitTaxReversalStatus } from "@/lib/admin/visit-tax-reversal-status";
import { ADD_ON_CATALOG, QUANTIFIED_ADD_ON_CATALOG, SOFA_CLEANING_STEPPER_LABEL } from "@/lib/pricing/add-ons";
import type { QuantifiedAddOnId } from "@/lib/pricing/types";
import RecordCashZellePaymentForm from "@/components/admin/RecordCashZellePaymentForm";
import RecordOutsidePaymentForm from "@/components/admin/RecordOutsidePaymentForm";
import {
  describeOutsidePaymentIneligibility,
  evaluateOutsidePaymentEligibility,
} from "@/lib/payments/outside-payment-eligibility";
import { previewServiceAmountAndTax } from "@/lib/payments/preview-service-amount-and-tax";
import { createStripeVisitPaymentGateway } from "@/lib/payments/visit-payment-gateway";
import { buildVisitPaymentQrCode } from "@/lib/payments/visit-qr-code";
import { createSupabaseBookingRepository } from "@/lib/booking/supabase-booking-repository";
import { estimateDuration } from "@/lib/scheduling/duration-engine";
import { findAvailableCleaners } from "@/lib/scheduling/find-available-cleaners";
import { createSupabaseSchedulingRepository } from "@/lib/scheduling/supabase-scheduling-repository";
import { resolveDisplayedQuantifiedQuantity } from "@/lib/scheduling/visit-quantified-add-ons";
import { createSupabaseConsentRepository } from "@/lib/consent/consent-repository";
import CardOnFileBadge from "@/components/admin/CardOnFileBadge";
import { customerHasCardOnFile } from "@/lib/admin/card-on-file";
import { BookingSummary } from "@/components/admin/BookingSummary";

const PRICED_ADD_ONS = Object.values(ADD_ON_CATALOG).filter((a) => a.kind !== "manual_quote");
const QUANTIFIED_ADD_ONS = Object.values(QUANTIFIED_ADD_ON_CATALOG);

function defaultQuantifiedQuantity(
  id: QuantifiedAddOnId,
  visitPricingSnapshot: unknown,
  bookingSnapshot: unknown
): number {
  return resolveDisplayedQuantifiedQuantity(id, visitPricingSnapshot, bookingSnapshot);
}
const RECURRING_CADENCE_OPTIONS = [
  { value: "weekly", label: "Weekly" },
  { value: "biweekly", label: "Every 2 Weeks" },
  { value: "every_4_weeks", label: "Every 4 Weeks" },
];

interface VisitDetailPageProps {
  params: Promise<{ visitId: string }>;
  searchParams: Promise<{ date?: string; startTime?: string }>;
}

export default async function AdminVisitDetailPage({ params, searchParams }: VisitDetailPageProps) {
  const { visitId } = await params;
  const query = await searchParams;

  const visit = await findServiceVisitDetail(visitId);
  if (!visit) notFound();

  const schedulingRepo = createSupabaseSchedulingRepository();

  const [events, fees, cleaners, durationInput, notifications] = await Promise.all([
    listServiceVisitEvents(visitId),
    listServiceFeeAssessments(visitId),
    listCleaners(),
    resolveDurationInputForVisit(visit),
    schedulingRepo.listServiceVisitNotifications(visitId),
  ]);
  const cleanerNameById = new Map(cleaners.map((c) => [c.id, c.name]));

  const canManage = visit.status === "scheduled";
  const rescheduleDate = query.date || (visit.confirmedStartAt ? localDateOf(visit.confirmedStartAt) : "");
  const rescheduleStartTime = query.startTime || (visit.confirmedStartAt ? localTimeOf(visit.confirmedStartAt) : "");
  const duration = durationInput ? estimateDuration(durationInput) : null;

  const availableCleaners =
    canManage && duration && rescheduleDate && rescheduleStartTime
      ? await findAvailableCleaners(schedulingRepo, {
          date: rescheduleDate,
          startTime: rescheduleStartTime,
          serviceMinutes: duration.estimatedServiceMinutes,
          timezone: visit.timezone,
          excludeServiceVisitId: visitId,
        })
      : null;

  // Universal recurring calendar (recurring_visit_plans) — present for both
  // Pay Per Cleaning and prepaid-package recurring relationships alike. A
  // package's own "change this/this-and-future" UI already lives on
  // /admin/packages/[packageId] (backed by the same universal calendar via
  // the package<->recurring plan link); this section is what gives a
  // Pay Per Cleaning customer's schedule the equivalent capability, since
  // no other admin page lists their upcoming planned occurrences.
  const recurringPlans = visit.recurringScheduleId ? await schedulingRepo.listRecurringVisitPlans(visit.recurringScheduleId) : [];
  const plannedRecurringPlans = recurringPlans.filter((p) => p.status === "planned");

  // Covers BOTH the recurring case (second-and-later visits under a
  // recurring_schedule) and the directly-booked one-time visit — both are
  // "Pay Per Cleaning" (as opposed to prepaid-package) and both are priced
  // via service_visit_pricing/estimateVisitPricing (see that file's own
  // doc comment for how the base amount differs by source).
  const isPayPerCleaningVisit = !visit.prepaidPackageId && (visit.status === "requested" || visit.status === "scheduled");
  // Finalize & Send applies regardless of payment model (Pay Per Cleaning
  // or prepaid-package) — the visit's Final Scope/pricing review window
  // opens once the cleaner marks work finished, and stays visible after
  // completion so admin can still see what was sent / resend it.
  const showFinalizeFlow = visit.status === "work_finished" || visit.status === "completed";
  const visitPricing = isPayPerCleaningVisit || showFinalizeFlow ? await schedulingRepo.findServiceVisitPricingByVisitId(visitId) : null;
  const finalTotalAlreadySent = notifications.some((n) => n.notificationType === "final_total_ready");
  const visitPaymentQr = showFinalizeFlow ? await buildVisitPaymentQrCode(visitId) : null;

  const consentRepo = createSupabaseConsentRepository();
  const activeConsentVersion = await consentRepo.findActiveVersion();
  const consentRecord = activeConsentVersion ? await consentRepo.findByCustomerAndVersion(visit.customerId, activeConsentVersion.id) : null;

  // Booking Authorization — a SEPARATE evidence group from the
  // customer-level Service Consent above. Reads booking_orders' own
  // immutable, booking-level snapshot columns (never the live
  // CANCELLATION_POLICY_TIERS/SAVED_PAYMENT_AUTHORIZATION_COPY constants),
  // so a historical booking keeps showing exactly what it accepted at
  // booking time. See buildBookingAuthorizationEvidence's own doc comment.
  const bookingRepo = createSupabaseBookingRepository();
  const bookingOrder = visit.bookingOrderId ? await bookingRepo.findBookingOrderById(visit.bookingOrderId) : null;
  const bookingAuthorization = buildBookingAuthorizationEvidence(bookingOrder);

  // Resolve booking summary data for the BookingSummary component
  // Uses single named input object for clarity
  const bookingSummary = await resolveBookingSummaryForVisit({
    visitId,
    customerId: visit.customerId,
    bookingOrderId: visit.bookingOrderId,
    quoteRequestId: visit.quoteRequestId,
    visitNumber: visit.visitNumber,
    prepaidPackageId: visit.prepaidPackageId,
    recurringScheduleId: visit.recurringScheduleId,
    cleaningType: visit.cleaningType,
    frequency: visit.frequency,
    serviceAddressLine1: visit.serviceAddressLine1,
    serviceAddressLine2: visit.serviceAddressLine2,
    serviceCity: visit.serviceCity,
    serviceState: visit.serviceState,
    serviceZip: visit.serviceZip,
  });

  // The baseline total for one-time/agreed-quote visits when no service_visit_pricing exists yet.
  // PR #36 scope: ONLY use bookingSummary.bookedTotal (already null for prepaid/recurring).
  // Do NOT fall back to bookingOrder.calculatedTotal — that would bypass the prepaid/recurring exclusion.
  const bookingBaselineTotal = bookingSummary?.bookedTotal ?? null;
  const finalScopeBaseline = resolveFinalScopeBaselineDisplay({
    bookedTotal: bookingBaselineTotal,
    hasVisitPricing: visitPricing != null,
    isPrepaidPackage: bookingSummary?.isPrepaidPackage ?? false,
    isRecurring: bookingSummary?.isRecurring ?? false,
  });

  // Payment row is needed for completed Cash/Zelle AND for CP-24 outside
  // payment eligibility on scheduled/work_finished/completed one-time visits.
  const visitPayment =
    visit.status === "completed" || visit.status === "scheduled" || visit.status === "work_finished"
      ? await schedulingRepo.findServiceVisitPaymentByVisitId(visitId)
      : null;

  // Feature 1 — "Record Cash/Zelle Payment Received": eligible whenever
  // pricing is confirmed and there's either no payment row yet at all, or
  // one exists but the customer never selected a tip (the exact gap this
  // feature closes — a visit whose customer intends to pay in person and
  // never opens /my/payments). Once a tip HAS been selected, the existing
  // "Record External Payment" form below (unchanged) is the right tool.
  const canRecordCashZelle =
    visit.status === "completed" && visitPricing?.priceStatus === "confirmed" && (!visitPayment || (visitPayment.status === "created" && !visitPayment.tipSelectionType));
  const cashZellePreview = canRecordCashZelle
    ? await (async () => {
        const fullVisit = await schedulingRepo.findServiceVisitById(visitId);
        return fullVisit ? previewServiceAmountAndTax(createStripeVisitPaymentGateway(), fullVisit, visitPricing!) : null;
      })()
    : null;

  // Feature 2 — "Revise & Resend Final Total": reopens a completed visit's
  // pricing/payment for correction. Never available once genuinely paid —
  // that's Issue Refund's job instead.
  const isPaymentSettled = isSettledVisitPaymentStatus(visitPayment?.status);
  const canReviseFinalTotal = visit.status === "completed" && visitPricing?.priceStatus === "confirmed" && !isPaymentSettled;
  const isRevisionInProgress = visitPricing?.priceStatus === "revision_in_progress";

  const progressStatus = computeVisitProgressStatus({
    visitStatus: visit.status,
    priceStatus: visitPricing?.priceStatus ?? null,
    finalTotalSent: finalTotalAlreadySent,
    paymentStatus: visitPayment?.status ?? null,
  });

  // Tax reconciliation retry UI (owner-admin operational recovery for the
  // per-visit custom PaymentIntent + Stripe Tax refund flow only — a
  // tax_reversal_reconciliations row is only ever created by
  // refund-visit-payment.ts when the original payment had a committed
  // Stripe Tax transaction to reverse, so this array is naturally empty
  // for a never-refunded visit, an external zelle/cash settlement (no
  // Stripe Tax involvement), or a visit whose refund had no tax to
  // reverse — no extra filtering is needed here beyond that existence
  // check. Deliberately does NOT apply to prepaid-package Checkout
  // automatic_tax refunds (refund-prepaid-package.ts never creates one —
  // see its own doc comment for why Stripe already handles that
  // automatically), and that page is untouched by this feature.
  const admin = await requireAdmin();
  const canRetryTaxReversal = hasCapability(admin.role, "issue_refund");
  // Custom Discount/Credit is a financial correction — owner-only, same
  // rule as voiding an invoice. This gate is a UX courtesy (hide the
  // control rather than show it disabled) — the actual authorization
  // boundary is assertCapability("financial_correction") inside
  // addCustomDiscountAction/removeCustomDiscountAction themselves.
  const canManageDiscounts = hasCapability(admin.role, "financial_correction");
  const canRecordOutsidePaymentCapability = hasCapability(admin.role, "record_outside_payment") && isOwnerEquivalent(admin.role);
  const fullVisitForOutside = canRecordOutsidePaymentCapability ? await schedulingRepo.findServiceVisitById(visitId) : null;
  const hasUnresolvedReferralRedemption =
    fullVisitForOutside != null ? await schedulingRepo.hasUnresolvedReferralRedemptionForVisit(visitId) : false;
  const outsideEligibility =
    fullVisitForOutside != null
      ? evaluateOutsidePaymentEligibility({
          isOwner: true,
          visit: fullVisitForOutside,
          pricing: visitPricing,
          payment: visitPayment,
          booking: bookingOrder
            ? {
                calculatedTotal: bookingOrder.calculatedTotal,
                bookingType: bookingOrder.bookingType,
                frequency: bookingOrder.frequency,
                status: bookingOrder.status,
              }
            : null,
          hasUnresolvedReferralRedemption,
        })
      : null;
  const showOutsidePaymentForm = Boolean(outsideEligibility?.eligible && outsideEligibility.serviceAmount != null);
  const outsideSettlement = visitPayment?.status === "paid" && visitPayment.taxSource === "manual" ? visitPayment : null;
  // Invoice/receipt links for any settled visit payment (card, cash, Zelle, outside).
  // Matching is visit-scoped only — never prepaid-package docs, never creates docs on load.
  const paymentDocuments =
    visitPayment != null && isSettledVisitPaymentStatus(visitPayment.status)
      ? await (async () => {
          const [invoices, receipts] = await Promise.all([
            schedulingRepo.listInvoicesForCustomer(visit.customerId),
            schedulingRepo.listReceiptsForCustomer(visit.customerId),
          ]);
          return resolveVisitPaymentDocuments({
            serviceVisitId: visitId,
            serviceVisitPaymentId: visitPayment.id,
            invoices,
            receipts,
          });
        })()
      : null;
  const taxReversalReconciliations = visitPayment
    ? await schedulingRepo.listTaxReversalReconciliationsForTarget("service_visit_payment", visitPayment.id)
    : [];
  const { pendingTaxReversals, hasSucceededTaxReversal } = computeVisitTaxReversalStatus(taxReversalReconciliations);

  const cardOnFile = await customerHasCardOnFile(visit.customerId);

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold text-foreground">Visit — {visit.customerName}</h1>
        <StatusBadge status={visit.status} />
        <CardOnFileBadge cardOnFile={cardOnFile} />
        <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium text-muted">
          {formatVisitProgressStatusLabel(progressStatus)}
        </span>
      </div>
      <p className="mt-1 text-sm text-muted">
        {visit.confirmedStartAt && visit.confirmedEndAt
          ? `${formatInstant(visit.confirmedStartAt)} – ${localTimeOf(visit.confirmedEndAt)}`
          : formatInstant(visit.requestedStartAt)}
        {" · "}
        {bookingSummary?.cleaningTypeLabel ?? getCleaningTypeLabel(visit.cleaningType)}
        {visit.visitNumber ? ` · Package visit ${visit.visitNumber}` : ""}
      </p>
      {(visit.serviceAddressLine1 || visit.serviceCity) && (
        <p className="text-sm text-muted">
          {[visit.serviceAddressLine1, visit.serviceAddressLine2, visit.serviceCity, visit.serviceState, visit.serviceZip]
            .filter(Boolean)
            .join(", ")}
        </p>
      )}
      {visit.assignedCleaners.length > 0 && (
        <p className="text-sm text-muted">Assigned: {visit.assignedCleaners.map((c) => c.cleanerName).join(", ")}</p>
      )}

      {/* Booking Summary - shows full quote/booking details */}
      {bookingSummary && (
        <div className="mt-6">
          <BookingSummary data={bookingSummary} showQuoteLink={true} showContact={true} />
        </div>
      )}

      {canManage && (
        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <div className="rounded-2xl border border-border bg-surface p-5">
            <h2 className="text-sm font-semibold text-foreground">Reassign cleaner(s)</h2>
            <ActionForm action={reassignCleanersAction} className="mt-3">
              <input type="hidden" name="visitId" value={visitId} />
              <div className="space-y-1">
                {cleaners.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      name="cleanerIds"
                      value={c.id}
                      defaultChecked={visit.assignedCleaners.some((a) => a.cleanerId === c.id)}
                    />
                    {c.name}
                    {!c.active && " (inactive)"}
                  </label>
                ))}
              </div>
              <button type="submit" className="mt-3 rounded-lg bg-primary px-4 py-1.5 text-sm font-semibold text-white hover:opacity-90">
                Update assignment
              </button>
            </ActionForm>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-5 sm:col-span-2">
            <h2 className="text-sm font-semibold text-foreground">Review &amp; Finalize Cleaning</h2>
            <p className="mt-1 text-xs text-muted">
              Use this once the cleaning is physically done. It opens Final Scope, where you confirm the price (or make adjustments) before sending the customer their Final Total. Does not charge or complete the visit yet.
            </p>
            {/* Reuses the existing scheduled -> work_finished transition
                (markServiceVisitWorkFinished) unchanged — this is a UI
                relabel/consolidation, not a new state-machine step. */}
            <ActionForm action={markWorkFinishedAction} className="mt-3">
              <input type="hidden" name="visitId" value={visitId} />
              <button type="submit" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90">
                Review &amp; Finalize Cleaning
              </button>
            </ActionForm>

            {/* "Mark completed" (skip Final Scope entirely) is kept for a
                rare simple visit that genuinely needs no scope/price
                review, but is deliberately de-emphasized so it never
                competes with the normal Review & Finalize Cleaning path —
                the underlying completeServiceVisit transition is unchanged. */}
            <details className="mt-4 rounded-lg border border-border p-3">
              <summary className="cursor-pointer text-xs font-medium text-muted">Advanced: skip scope review</summary>
              <p className="mt-2 text-xs text-muted">
                {visit.prepaidPackageId
                  ? "This will consume exactly one package credit. The customer is not charged automatically — they'll review and pay (including any tip) through their own portal, or you can record a Cash/Zelle payment once received."
                  : "This does not charge the customer automatically — they'll review and pay (including any tip) through their own portal, or you can record a Cash/Zelle payment once received."}
              </p>
              <p className="mt-1 text-xs text-muted">Only use this for a simple visit that needs no scope or price review at all. Otherwise use &quot;Review &amp; Finalize Cleaning&quot; above.</p>
              <ActionForm action={completeVisitAction} className="mt-3">
                <input type="hidden" name="visitId" value={visitId} />
                <button type="submit" className="rounded-lg border border-border px-4 py-1.5 text-sm font-medium text-foreground hover:bg-background-alt">
                  Mark completed (skip Final Scope)
                </button>
              </ActionForm>
            </details>
          </div>
        </div>
      )}

      {canManage && (
        <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold text-foreground">Reschedule</h2>
          <form method="GET" className="mt-3 flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-muted" htmlFor="date">
                Date
              </label>
              <input id="date" name="date" type="date" defaultValue={rescheduleDate} className="mt-1 rounded-lg border border-border px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted" htmlFor="startTime">
                Start time
              </label>
              <input id="startTime" name="startTime" type="time" defaultValue={rescheduleStartTime} className="mt-1 rounded-lg border border-border px-3 py-1.5 text-sm" />
            </div>
            <button type="submit" className="rounded-lg border border-border px-4 py-1.5 text-sm font-medium text-foreground hover:bg-background-alt">
              Check availability
            </button>
          </form>

          {availableCleaners && (
            <ActionForm action={rescheduleVisitAction} className="mt-4">
              <input type="hidden" name="visitId" value={visitId} />
              <input type="hidden" name="date" value={rescheduleDate} />
              <input type="hidden" name="startTime" value={rescheduleStartTime} />
              <p className="text-xs text-muted">Choose cleaner(s) for the new time:</p>
              <div className="mt-1 space-y-1">
                {availableCleaners.cleaners.map((c) => (
                  <label key={c.cleanerId} className={`flex items-center gap-2 text-sm ${c.available ? "text-foreground" : "text-muted"}`}>
                    <input type="checkbox" name="cleanerIds" value={c.cleanerId} disabled={!c.available} defaultChecked={c.available && visit.assignedCleaners.some((a) => a.cleanerId === c.cleanerId)} />
                    {cleanerNameById.get(c.cleanerId) ?? c.cleanerId}
                    {!c.available && " (unavailable)"}
                  </label>
                ))}
              </div>
              <button type="submit" className="mt-3 rounded-lg bg-primary px-4 py-1.5 text-sm font-semibold text-white hover:opacity-90">
                Confirm new time
              </button>
            </ActionForm>
          )}
        </div>
      )}

      {canManage && (
        <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold text-foreground">Cancel visit</h2>
          <div className="mt-2 text-xs text-muted">
            <p className="font-medium text-foreground">Cancellation policy:</p>
            <ul className="mt-1 list-disc pl-4">
              {CANCELLATION_POLICY_TIERS.map((tier) => (
                <li key={tier.window}>
                  {tier.window}: {tier.fee}
                </li>
              ))}
            </ul>
          </div>
          <ActionForm action={cancelVisitAction} className="mt-3">
            <input type="hidden" name="visitId" value={visitId} />
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" name="noAccess" />
              Cleaner was dispatched / no access at the property
            </label>
            <label className="mt-2 block text-xs font-medium text-muted" htmlFor="reason">
              Reason (optional)
            </label>
            <input id="reason" name="reason" type="text" className="mt-1 w-full rounded-lg border border-border px-3 py-1.5 text-sm" />
            <button type="submit" className="mt-3 rounded-lg border border-red-300 px-4 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50">
              Cancel this visit
            </button>
          </ActionForm>
        </div>
      )}

      {fees.length > 0 && (
        <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold text-foreground">Fee assessments</h2>
          <ul className="mt-3 space-y-3">
            {fees.map((fee) => (
              <li key={fee.id} className="text-sm">
                <p className="text-foreground">
                  {formatMoney(fee.amount)} — {fee.feeType} ({fee.state})
                </p>
                {fee.reason && <p className="text-muted">{fee.reason}</p>}
                {fee.state === "assessed" && (
                  <>
                    <ActionForm action={waiveFeeAction} className="mt-1">
                      <input type="hidden" name="feeAssessmentId" value={fee.id} />
                      <input type="hidden" name="visitId" value={visitId} />
                      <div className="flex flex-wrap items-center gap-2">
                        <input name="reason" type="text" placeholder="Reason for waiving" className="rounded-lg border border-border px-2 py-1 text-xs" required />
                        <button type="submit" className="rounded-lg border border-border px-3 py-1 text-xs font-medium text-foreground hover:bg-background-alt">
                          Waive
                        </button>
                      </div>
                    </ActionForm>
                    <ActionForm action={collectServiceFeeAction} className="mt-1">
                      <input type="hidden" name="feeAssessmentId" value={fee.id} />
                      <div className="flex flex-wrap items-center gap-2">
                        <select name="collectionMethod" className="rounded-lg border border-border px-2 py-1 text-xs">
                          <option value="zelle">Zelle</option>
                          <option value="cash">Cash</option>
                        </select>
                        <input name="externalPaymentReference" type="text" placeholder="Reference (optional)" className="rounded-lg border border-border px-2 py-1 text-xs" />
                        <button type="submit" className="rounded-lg border border-border px-3 py-1 text-xs font-medium text-foreground hover:bg-background-alt">
                          Record Fee Collection
                        </button>
                      </div>
                    </ActionForm>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {showFinalizeFlow && (
        <div className="mt-6 rounded-2xl border border-border bg-surface p-5 space-y-4">
          <h2 className="text-sm font-semibold text-foreground">Final Scope &amp; Finalize &amp; Send</h2>

          {/* Final Scope pricing - preserves production behavior */}
          <dl className="space-y-1 text-sm text-foreground">
            {/* For one-time/agreed-quote visits with no pricing row yet, show the booked baseline */}
            {finalScopeBaseline.kind === "one_time_baseline" && (
              <>
                <div>Booked total: {formatMoney(finalScopeBaseline.bookedTotal)}</div>
                <div className="text-muted">Additional charges: {formatMoney(finalScopeBaseline.additionalCharges)}</div>
                <div className="text-muted">Adjustments: {formatMoney(finalScopeBaseline.adjustments)}</div>
                <div className="font-medium">Total to send: {formatMoney(finalScopeBaseline.totalToSend)}</div>
              </>
            )}

            {/* Production behavior: show visit pricing when available */}
            {visitPricing && (
              <>
                <div>Originally approved: {visitPricing.previouslyApprovedAmount != null ? formatMoney(visitPricing.previouslyApprovedAmount) : "Not yet approved"}</div>
                {visitPricing.customChargeAmount > 0 && <div className="text-muted">Custom charges: +{formatMoney(visitPricing.customChargeAmount)}</div>}
                {visitPricing.customDiscountAmount > 0 && <div className="text-muted">Custom discount/credit: -{formatMoney(visitPricing.customDiscountAmount)}</div>}
                <div>Final (current estimate): {formatMoney(visitPricing.totalAmount)}</div>
              </>
            )}

            {/* Fallback when no pricing and no verified one-time booked total (preserves production "No estimate yet") */}
            {!visitPricing && finalScopeBaseline.kind === "no_estimate" && (
              <div>Final (current estimate): No estimate yet</div>
            )}

          </dl>

          {/* Complete is the move service LEVEL — shown on BookingSummary, not as an add-on */}
          {bookingSummary?.movePackageLevel === "complete" && (
            <p className="text-xs text-muted">
              Complete move level selected (includes refrigerator, oven, and inside cabinets / kitchen appliances).
            </p>
          )}

          {/* Original approved amount - only show if different from current */}
          {visitPricing?.previouslyApprovedAmount !== null &&
            visitPricing?.previouslyApprovedAmount !== undefined &&
            visitPricing.previouslyApprovedAmount !== visitPricing.totalAmount && (
            <p className="text-xs text-muted">
              Previously approved: {formatMoney(visitPricing.previouslyApprovedAmount)}
            </p>
          )}

          {/* Customer approval and Final Total status - appears exactly once */}
          <div className="flex items-center gap-4 text-sm">
            <div>
              Customer approval required:{" "}
              <span className={visitPricing?.requiresCustomerApproval ? "font-semibold text-amber-700" : "font-semibold text-emerald-700"}>
                {visitPricing?.requiresCustomerApproval ? "YES" : "NO"}
              </span>
            </div>
            <div className="text-xs text-muted">Final Total sent: {finalTotalAlreadySent ? "Yes" : "Not yet"}</div>
          </div>

          {isRevisionInProgress && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
              <p className="text-sm font-semibold text-amber-900">Revision in progress</p>
              <p className="mt-1 text-xs text-amber-800">
                This visit&apos;s Final Total is being revised. The customer&apos;s prior tip selection and any in-progress payment attempt were reset — make your
                adjustments below, then Finalize &amp; Send to confirm and resend the corrected total.
              </p>
            </div>
          )}

          {visit.status === "completed" && !isRevisionInProgress && canManageDiscounts && (
            <div className="rounded-xl border border-border p-3">
              {canReviseFinalTotal ? (
                <>
                  <p className="text-sm font-medium text-foreground">Need to correct an already-sent Final Total?</p>
                  <p className="mt-1 text-xs text-muted">
                    Reopens this visit&apos;s pricing for correction (the cleaning itself stays marked completed). Cancels any live payment attempt first. Only
                    available before the customer has paid.
                  </p>
                  <ActionForm action={startVisitPricingRevisionAction} className="mt-2 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="serviceVisitId" value={visitId} />
                    <input name="reason" type="text" placeholder="Reason for revising" required className="rounded-lg border border-border px-2 py-1 text-xs" />
                    <button type="submit" className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100">
                      Revise Final Total
                    </button>
                  </ActionForm>
                </>
              ) : (
                <p className="text-xs text-muted">This visit has already been paid — use Issue Refund (below) to correct it instead of revising the Final Total.</p>
              )}
            </div>
          )}

          {(visit.status === "work_finished" || (visit.status === "completed" && isRevisionInProgress)) && (
            <>
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-3">
                <p className="text-sm font-medium text-foreground">A. No changes — use booking price</p>
                <p className="mt-1 text-xs text-muted">
                  Nothing below needs to change for this visit. Send the Final Total using the price as booked.
                </p>
                <ActionForm action={finalizeAndSendAction} className="mt-2">
                  <input type="hidden" name="serviceVisitId" value={visitId} />
                  <button type="submit" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90">
                    Finalize &amp; Send (no changes)
                  </button>
                </ActionForm>
              </div>

              <details className="rounded-xl border border-border p-3">
                <summary className="cursor-pointer text-sm font-medium text-foreground">B. Make adjustments</summary>
                <div className="mt-3 space-y-4">
              <div>
                <p className="text-xs font-medium text-muted">
                  Final scope — Add-ons / Extras (classic checkboxes plus total sofa seats / windows for this visit):
                </p>
                <ActionForm action={updateFinalScopeAction} className="mt-2 space-y-2">
                  <input type="hidden" name="serviceVisitId" value={visitId} />
                  <div className="flex flex-wrap gap-3">
                    {PRICED_ADD_ONS.map((addOn) => (
                      <label key={addOn.id} className="flex items-center gap-1.5 text-sm text-foreground">
                        <input type="checkbox" name="addOnIds" value={addOn.id} defaultChecked={visitPricing?.addOnIds.includes(addOn.id)} />
                        {addOn.label} ({formatMoney(addOn.amount ?? 0)})
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-4">
                    {QUANTIFIED_ADD_ONS.map((addOn) => (
                      <label key={addOn.id} className="flex items-center gap-2 text-sm text-foreground">
                        <span>
                          {addOn.id === "sofa_cleaning" ? SOFA_CLEANING_STEPPER_LABEL : addOn.label} ({formatMoney(addOn.perUnitAmount)}
                          /{addOn.id === "sofa_cleaning" ? "seat" : "window"})
                        </span>
                        <input
                          type="number"
                          name={`quantified_${addOn.id}`}
                          min={0}
                          max={1000}
                          step={1}
                          defaultValue={defaultQuantifiedQuantity(
                            addOn.id,
                            visitPricing?.pricingSnapshot,
                            bookingOrder?.pricingSnapshot
                          )}
                          className="w-20 rounded-lg border border-border px-2 py-1 text-sm"
                        />
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-muted">
                    Enter the total seats/windows for this visit. Package or plan inclusions are not charged again —
                    only an increase creates an extra amount due.
                  </p>
                  <button type="submit" className="rounded-lg border border-border px-4 py-1.5 text-sm font-medium text-foreground hover:bg-background-alt">
                    Update Final Scope
                  </button>
                </ActionForm>
              </div>

              <div className="rounded-xl border border-border p-3">
                <p className="text-xs font-medium text-muted">Custom Charges</p>
                <ActionForm action={addCustomChargeAction} className="mt-2 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="serviceVisitId" value={visitId} />
                  <div>
                    <label className="block text-xs text-muted" htmlFor="customChargeDescription">
                      Reason / description
                    </label>
                    <input
                      id="customChargeDescription"
                      name="description"
                      type="text"
                      placeholder="e.g. Extra wall cleaning"
                      required
                      className="mt-1 rounded-lg border border-border px-2 py-1 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-muted" htmlFor="customChargeAmount">
                      Amount
                    </label>
                    <div className="mt-1 flex items-center gap-1">
                      <span className="text-sm text-muted">$</span>
                      <input id="customChargeAmount" name="amount" type="number" min="0.01" step="0.01" required className="w-24 rounded-lg border border-border px-2 py-1 text-sm" />
                    </div>
                  </div>
                  <button type="submit" className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-background-alt">
                    Add charge
                  </button>
                </ActionForm>

                {visitPricing && visitPricing.customAdjustments.filter((a) => a.type === "custom_charge").length > 0 && (
                  <ul className="mt-2 space-y-1 text-sm">
                    {visitPricing.customAdjustments
                      .filter((a) => a.type === "custom_charge")
                      .map((a) => (
                        <li key={a.id} className="flex items-center justify-between gap-2">
                          <span className="text-foreground">{a.description}</span>
                          <span className="flex items-center gap-2">
                            <span className="font-medium text-foreground">+{formatMoney(a.amount)}</span>
                            <ActionForm action={removeCustomChargeAction}>
                              <input type="hidden" name="serviceVisitId" value={visitId} />
                              <input type="hidden" name="adjustmentId" value={a.id} />
                              <button type="submit" className="text-xs font-medium text-red-600 hover:underline">
                                Remove
                              </button>
                            </ActionForm>
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              </div>

              {canManageDiscounts && (
                <div className="rounded-xl border border-border p-3">
                  <p className="text-xs font-medium text-muted">Custom Discount / Credit</p>
                  <ActionForm action={addCustomDiscountAction} className="mt-2 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="serviceVisitId" value={visitId} />
                    <div>
                      <label className="block text-xs text-muted" htmlFor="customDiscountDescription">
                        Reason / description
                      </label>
                      <input
                        id="customDiscountDescription"
                        name="description"
                        type="text"
                        placeholder="e.g. Service recovery credit"
                        required
                        className="mt-1 rounded-lg border border-border px-2 py-1 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted" htmlFor="customDiscountAmount">
                        Amount
                      </label>
                      <div className="mt-1 flex items-center gap-1">
                        <span className="text-sm text-muted">$</span>
                        <input id="customDiscountAmount" name="amount" type="number" min="0.01" step="0.01" required className="w-24 rounded-lg border border-border px-2 py-1 text-sm" />
                      </div>
                    </div>
                    <button type="submit" className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-background-alt">
                      Add discount/credit
                    </button>
                  </ActionForm>

                  {visitPricing && visitPricing.customAdjustments.filter((a) => a.type === "custom_discount").length > 0 && (
                    <ul className="mt-2 space-y-1 text-sm">
                      {visitPricing.customAdjustments
                        .filter((a) => a.type === "custom_discount")
                        .map((a) => (
                          <li key={a.id} className="flex items-center justify-between gap-2">
                            <span className="text-foreground">{a.description}</span>
                            <span className="flex items-center gap-2">
                              <span className="font-medium text-foreground">-{formatMoney(a.amount)}</span>
                              <ActionForm action={removeCustomDiscountAction}>
                                <input type="hidden" name="serviceVisitId" value={visitId} />
                                <input type="hidden" name="adjustmentId" value={a.id} />
                                <button type="submit" className="text-xs font-medium text-red-600 hover:underline">
                                  Remove
                                </button>
                              </ActionForm>
                            </span>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              )}

              <ActionForm action={finalizeAndSendAction}>
                <input type="hidden" name="serviceVisitId" value={visitId} />
                <button type="submit" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90">
                  Finalize &amp; Send (with adjustments)
                </button>
              </ActionForm>
                </div>
              </details>
            </>
          )}

          {finalTotalAlreadySent && (
            <ActionForm action={resendFinalTotalLinkAction}>
              <input type="hidden" name="serviceVisitId" value={visitId} />
              <button type="submit" className="rounded-lg border border-border px-4 py-1.5 text-sm font-medium text-foreground hover:bg-background-alt">
                Resend Final Total Link
              </button>
            </ActionForm>
          )}

          {visitPaymentQr && (
            <details className="rounded-lg border border-border p-3">
              <summary className="cursor-pointer text-sm font-medium text-foreground">Show Payment QR</summary>
              <div className="mt-3 flex flex-col items-start gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={visitPaymentQr.qrDataUrl} alt="QR code linking to this visit's secure Final Total payment screen" width={240} height={240} />
                <p className="text-xs text-muted break-all">{visitPaymentQr.url}</p>
              </div>
            </details>
          )}
        </div>
      )}

      {isPayPerCleaningVisit && (
        <details className="mt-6 rounded-2xl border border-border bg-surface p-5">
          {/* De-emphasized on purpose: this is a PRE-visit add-on/price
              adjustment (before the cleaning happens), a different concern
              from the post-visit Final Scope review above. Kept available
              but collapsed so it never competes with "Review & Finalize
              Cleaning" as a normal action on a Scheduled visit. */}
          <summary className="cursor-pointer text-sm font-semibold text-foreground">
            Advanced: adjust price before the visit (Pay Per Cleaning)
          </summary>
          {visitPricing && (
            <p className="mt-2 text-xs text-muted">
              Current estimate: {formatMoney(visitPricing.totalAmount)} — {visitPricing.priceStatus}
              {visitPricing.requiresCustomerApproval ? " (awaiting customer approval on the last increase)" : ""}
            </p>
          )}
          <ActionForm action={confirmVisitPricingAction} className="mt-3 space-y-2">
            <input type="hidden" name="serviceVisitId" value={visitId} />
            <div className="flex flex-wrap gap-3">
              {PRICED_ADD_ONS.map((addOn) => (
                <label key={addOn.id} className="flex items-center gap-1.5 text-sm text-foreground">
                  <input type="checkbox" name="addOnIds" value={addOn.id} defaultChecked={visitPricing?.addOnIds.includes(addOn.id)} />
                  {addOn.label} ({formatMoney(addOn.amount ?? 0)})
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-4">
              {QUANTIFIED_ADD_ONS.map((addOn) => (
                <label key={addOn.id} className="flex items-center gap-2 text-sm text-foreground">
                  <span>
                    {addOn.id === "sofa_cleaning" ? SOFA_CLEANING_STEPPER_LABEL : addOn.label} ({formatMoney(addOn.perUnitAmount)}
                    /{addOn.id === "sofa_cleaning" ? "seat" : "window"})
                  </span>
                  <input
                    type="number"
                    name={`quantified_${addOn.id}`}
                    min={0}
                    max={1000}
                    step={1}
                    defaultValue={defaultQuantifiedQuantity(
                      addOn.id,
                      visitPricing?.pricingSnapshot,
                      bookingOrder?.pricingSnapshot
                    )}
                    className="w-20 rounded-lg border border-border px-2 py-1 text-sm"
                  />
                </label>
              ))}
            </div>
            <button type="submit" className="rounded-lg bg-primary px-4 py-1.5 text-sm font-semibold text-white hover:opacity-90">
              Confirm final price
            </button>
          </ActionForm>
        </details>
      )}

      {(visitPayment ||
        canRecordCashZelle ||
        showOutsidePaymentForm ||
        (canRecordOutsidePaymentCapability && outsideEligibility && !outsideEligibility.eligible)) && (
        <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold text-foreground">Payment</h2>
          {visitPayment && (
            <dl className="mt-2 space-y-1 text-xs text-muted">
              <div>Status: {visit.status === "completed" ? "Completed" : visit.status}</div>
              <div>Payment: {visitPayment.status === "paid" ? "Paid" : visitPayment.status}</div>
              <div>Approved service/extras: {formatMoney(visitPayment.approvedAmount)}</div>
              {visitPayment.tipAmount !== null && <div>Tip: {formatMoney(visitPayment.tipAmount)}</div>}
              {visitPayment.taxAmount !== null && <div>Tax: {formatMoney(visitPayment.taxAmount)}</div>}
              {visitPayment.totalAmount !== null && (
                <div>{outsideSettlement ? "Total received" : "Total charged"}: {formatMoney(visitPayment.totalAmount)}</div>
              )}
              {outsideSettlement && <div>Amount to collect: {formatMoney(0)}</div>}
              {visitPayment.paymentMethodType && (
                <div>
                  Method: {visitPayment.paymentMethodType === "stripe_card" ? `Card${visitPayment.cardBrand ? ` — ${visitPayment.cardBrand} •••• ${visitPayment.cardLast4}` : ""}` : visitPayment.paymentMethodType === "zelle" ? "Zelle" : "Cash"}
                </div>
              )}
              {outsideSettlement?.paymentReceivedOn && (
                <div>Date received (America/Chicago): {outsideSettlement.paymentReceivedOn}</div>
              )}
              {outsideSettlement?.paidAt && <div>Recorded at: {formatInstant(outsideSettlement.paidAt.toISOString())}</div>}
              {outsideSettlement?.recordedByAdminUserId && <div>Recorded by: owner admin</div>}
              {outsideSettlement && <div>Customer notifications: Suppressed</div>}
              {paymentDocuments && (
                <>
                  <div className="flex min-h-[44px] flex-wrap items-center gap-x-1 break-words">
                    <span>Invoice:</span>
                    {paymentDocuments.invoice ? (
                      <Link
                        href={`/admin/invoices/${paymentDocuments.invoice.id}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center text-secondary underline underline-offset-2 hover:opacity-90"
                      >
                        {paymentDocuments.invoice.invoiceNumber} ({paymentDocuments.invoice.paymentStatus})
                      </Link>
                    ) : (
                      <span>Not issued</span>
                    )}
                  </div>
                  <div className="flex min-h-[44px] flex-wrap items-center gap-x-1 break-words">
                    <span>Receipt:</span>
                    {paymentDocuments.receipt ? (
                      <Link
                        href={`/admin/receipts/${paymentDocuments.receipt.id}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center text-secondary underline underline-offset-2 hover:opacity-90"
                      >
                        {paymentDocuments.receipt.receiptNumber}
                      </Link>
                    ) : (
                      <span>Not issued</span>
                    )}
                  </div>
                </>
              )}
              {outsideSettlement?.outsidePaymentPrivateNote && isOwnerEquivalent(admin.role) && (
                <div>Private note: {outsideSettlement.outsidePaymentPrivateNote}</div>
              )}
              {visitPayment.externalPaymentReference && <div>Reference: {visitPayment.externalPaymentReference}</div>}
              {visitPayment.stripePaymentIntentId && <div>Stripe PaymentIntent: {visitPayment.stripePaymentIntentId}</div>}
              {visitPayment.stripeTaxCalculationId && <div>Stripe Tax Calculation: {visitPayment.stripeTaxCalculationId}</div>}
              {visitPayment.stripeTaxTransactionId && <div>Stripe Tax Transaction: {visitPayment.stripeTaxTransactionId}</div>}
              <div>Tax sync status: {visitPayment.taxTransactionStatus}</div>
              {visitPayment.taxTransactionFailureMessage && <div className="text-red-600">Tax sync issue: {visitPayment.taxTransactionFailureMessage}</div>}
              {visitPayment.failureMessage && <div className="text-red-600">Payment failure: {visitPayment.failureMessage}</div>}
              {visitPayment.refundedAmount > 0 && <div>Refunded: {formatMoney(visitPayment.refundedAmount)}</div>}
            </dl>
          )}

          {showOutsidePaymentForm && outsideEligibility?.serviceAmount != null && (
            <RecordOutsidePaymentForm
              serviceVisitId={visitId}
              customerName={visit.customerName}
              serviceLabel={bookingSummary?.cleaningTypeLabel ?? getCleaningTypeLabel(visit.cleaningType)}
              serviceAmount={outsideEligibility.serviceAmount}
              needsCompletionConfirmation={outsideEligibility.needsCompletionConfirmation}
            />
          )}

          {canRecordOutsidePaymentCapability &&
            outsideEligibility &&
            !outsideEligibility.eligible &&
            !outsideSettlement && (
              <p className="mt-3 text-xs text-muted">
                Outside payment unavailable: {describeOutsidePaymentIneligibility(outsideEligibility.reason)}
              </p>
            )}

          {canRecordCashZelle && cashZellePreview && (
            <div className="mt-3">
              <p className="text-xs font-medium text-muted">
                {visitPayment ? "Customer hasn't selected a tip yet — record what was actually received in person:" : "Record a payment the customer paid in person (no payment review has been started yet):"}
              </p>
              <RecordCashZellePaymentForm serviceVisitId={visitId} preview={cashZellePreview} />
            </div>
          )}

          {visitPayment && visitPayment.status === "created" && visitPayment.tipSelectionType && (
            <ActionForm action={recordExternalPaymentAction} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="serviceVisitId" value={visitId} />
              <select name="paymentMethodType" className="rounded-lg border border-border px-3 py-1.5 text-sm">
                <option value="zelle">Zelle</option>
                <option value="cash">Cash</option>
              </select>
              <input name="externalPaymentReference" placeholder="Reference (optional)" className="rounded-lg border border-border px-3 py-1.5 text-sm" />
              <button type="submit" className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-background-alt">
                Record External Payment
              </button>
            </ActionForm>
          )}

          {visitPayment && visitPayment.status === "paid" && (visitPayment.taxTransactionStatus === "pending" || visitPayment.taxTransactionStatus === "failed") && (
            <ActionForm action={retryTaxSyncAction} className="mt-3">
              <input type="hidden" name="serviceVisitPaymentId" value={visitPayment.id} />
              <button type="submit" className="rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-background-alt">
                Retry Tax Sync
              </button>
            </ActionForm>
          )}

          {visitPayment && (visitPayment.status === "paid" || visitPayment.status === "partially_refunded") && (
            <ActionForm action={refundPaymentAction} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="serviceVisitId" value={visitId} />
              <input name="refundAmount" type="number" step="0.01" min="0.01" placeholder="Refund amount" required className="w-32 rounded-lg border border-border px-3 py-1.5 text-sm" />
              <input name="reason" type="text" placeholder="Reason for refund" required className="rounded-lg border border-border px-3 py-1.5 text-sm" />
              <button type="submit" className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-background-alt">
                Issue Refund
              </button>
            </ActionForm>
          )}

          {pendingTaxReversals.length > 0 && (
            <div className="mt-3 space-y-2">
              {pendingTaxReversals.map((r) => (
                <div key={r.id} className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">
                  <p className="font-semibold text-amber-900">Tax reconciliation needs attention</p>
                  <dl className="mt-1 space-y-0.5 text-amber-800">
                    <div>Customer refund: Completed</div>
                    <div>Tax reversal: {r.status === "failed" ? "Failed" : "Pending"}</div>
                    <div>Amount: {formatMoney(r.intendedAmount)}</div>
                  </dl>
                  {r.failureMessage && <p className="mt-1 text-amber-700">{r.failureMessage}</p>}
                  {canRetryTaxReversal ? (
                    <ActionForm action={retryTaxReversalAction} className="mt-2">
                      <input type="hidden" name="reconciliationId" value={r.id} />
                      <button type="submit" className="rounded-md border border-amber-400 bg-white px-2 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100">
                        Retry Tax Reconciliation
                      </button>
                    </ActionForm>
                  ) : (
                    <p className="mt-2 text-amber-700">Retry requires owner access.</p>
                  )}
                </div>
              ))}
            </div>
          )}
          {pendingTaxReversals.length === 0 && hasSucceededTaxReversal && <p className="mt-2 text-xs text-emerald-700">Tax: Reconciled</p>}
        </div>
      )}

      {plannedRecurringPlans.length > 0 && (
        <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold text-foreground">Upcoming planned occurrences</h2>
          <p className="mt-1 text-xs text-muted">
            From this recurring schedule&apos;s universal calendar — not yet real appointments.
          </p>
          <ul className="mt-3 space-y-2">
            {plannedRecurringPlans.map((plan) => (
              <li key={plan.id} className="rounded-lg border border-border p-3 text-sm">
                <p className="font-medium text-foreground">
                  Visit #{plan.visitNumber} — {plan.plannedDate} at {plan.plannedStartTime}
                </p>
                <ActionForm action={editRecurringVisitDateAction} className="mt-2 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="recurringVisitPlanId" value={plan.id} />
                  <div>
                    <label className="block text-xs text-muted">New date</label>
                    <input name="date" type="date" defaultValue={plan.plannedDate} className="mt-1 rounded-md border border-border px-2 py-1 text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs text-muted">New time</label>
                    <input name="startTime" type="time" defaultValue={plan.plannedStartTime} className="mt-1 rounded-md border border-border px-2 py-1 text-xs" />
                  </div>
                  <button type="submit" className="rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-background-alt">
                    Change this occurrence
                  </button>
                </ActionForm>
              </li>
            ))}
          </ul>

          <div className="mt-4 border-t border-border pt-4">
            <h3 className="text-xs font-semibold text-foreground">Change this and future</h3>
            <ActionForm action={editRecurringCadenceAction} className="mt-2 flex flex-wrap items-end gap-3">
              <input type="hidden" name="recurringScheduleId" value={visit.recurringScheduleId ?? ""} />
              <div>
                <label className="block text-xs font-medium text-muted" htmlFor="effectiveFromVisitNumber">
                  Starting at visit #
                </label>
                <select id="effectiveFromVisitNumber" name="effectiveFromVisitNumber" className="mt-1 rounded-lg border border-border px-3 py-1.5 text-sm">
                  {plannedRecurringPlans.map((p) => (
                    <option key={p.id} value={p.visitNumber}>
                      {p.visitNumber}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted" htmlFor="newCadence">
                  New cadence
                </label>
                <select id="newCadence" name="newCadence" className="mt-1 rounded-lg border border-border px-3 py-1.5 text-sm">
                  {RECURRING_CADENCE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted" htmlFor="newFirstDate">
                  New first date
                </label>
                <input id="newFirstDate" name="newFirstDate" type="date" required className="mt-1 rounded-lg border border-border px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted" htmlFor="newFirstStartTime">
                  Start time
                </label>
                <input id="newFirstStartTime" name="newFirstStartTime" type="time" defaultValue="10:00" required className="mt-1 rounded-lg border border-border px-3 py-1.5 text-sm" />
              </div>
              <button type="submit" className="rounded-lg border border-border px-4 py-1.5 text-sm font-medium text-foreground hover:bg-background-alt">
                Update dates only
              </button>
            </ActionForm>
          </div>
        </div>
      )}

      {activeConsentVersion && (
        <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold text-foreground">A. Service Consent</h2>
          <p className="mt-1 text-xs text-muted">Customer-level agreement to CleanPerfecto&apos;s Service Terms — separate from this specific booking&apos;s authorization below.</p>
          {consentRecord ? (
            <>
              <p className="mt-2 text-sm text-foreground">
                {consentRecord.state === "signed" ? (
                  <span className="font-medium text-emerald-700">Signed</span>
                ) : (
                  <span className="font-medium text-amber-700">Action Required — {consentRecord.state}</span>
                )}
                {" · "}version {activeConsentVersion.versionLabel}
              </p>
              <p className="mt-1 text-xs text-muted">
                Sent {formatInstant(consentRecord.sentAt.toISOString())}
                {consentRecord.viewedAt ? ` · Viewed ${formatInstant(consentRecord.viewedAt.toISOString())}` : ""}
                {consentRecord.declinedAt ? ` · Declined ${formatInstant(consentRecord.declinedAt.toISOString())}` : ""}
                {consentRecord.signedAt ? ` · Signed ${formatInstant(consentRecord.signedAt.toISOString())}` : ""}
              </p>
              {consentRecord.state === "signed" && (
                <div className="mt-3 space-y-2">
                  <details className="rounded-lg border border-border p-3 text-xs text-foreground">
                    <summary className="cursor-pointer font-medium">View Signed Consent</summary>
                    <p className="mt-2 whitespace-pre-wrap text-muted">Signed by: {consentRecord.signedName}</p>
                    <p className="mt-2 whitespace-pre-wrap">{consentRecord.acceptedTextSnapshot}</p>
                  </details>
                  {consentRecord.signedDocumentPath ? (
                    <a
                      href={`/admin/consent/${consentRecord.id}/document`}
                      className="inline-block rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-background-alt"
                    >
                      Download Signed PDF
                    </a>
                  ) : (
                    <ActionForm action={retrySignedConsentDocumentAction}>
                      <input type="hidden" name="consentId" value={consentRecord.id} />
                      <button type="submit" className="rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-background-alt">
                        Generate signed document
                      </button>
                    </ActionForm>
                  )}
                </div>
              )}
              {consentRecord.state !== "signed" && (
                <ActionForm action={resendConsentRequestAction} className="mt-3">
                  <input type="hidden" name="customerId" value={visit.customerId} />
                  <button type="submit" className="rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-background-alt">
                    Resend consent request
                  </button>
                </ActionForm>
              )}
            </>
          ) : (
            <p className="mt-2 text-sm text-amber-700">Action Required — not sent</p>
          )}
        </div>
      )}

      <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
        <h2 className="text-sm font-semibold text-foreground">B. Booking Authorization</h2>
        <p className="mt-1 text-xs text-muted">
          What THIS booking specifically accepted — cancellation policy and payment-method authorization, frozen verbatim at booking time. Never rebuilt from today&apos;s policy wording.
        </p>
        {bookingAuthorization.hasEvidence ? (
          <dl className="mt-3 space-y-3 text-sm">
            <div>
              <dt className="text-xs font-medium text-muted">Cancellation policy version</dt>
              <dd className="text-foreground">{bookingAuthorization.cancellationPolicyVersion ?? "Not recorded (legacy booking)"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted">Cancellation policy — exact text accepted</dt>
              <dd className="mt-1 whitespace-pre-wrap rounded-lg bg-background-alt p-3 text-xs text-foreground">
                {bookingAuthorization.cancellationPolicyTextSnapshot ?? "Not recorded (legacy booking)"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted">Payment-method authorization — exact text accepted</dt>
              <dd className="mt-1 whitespace-pre-wrap rounded-lg bg-background-alt p-3 text-xs text-foreground">
                {bookingAuthorization.paymentAuthorizationTextSnapshot ?? "Not recorded (legacy booking)"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted">Accepted at</dt>
              <dd className="text-foreground">
                {bookingAuthorization.paymentAuthorizationAcceptedAt ? formatInstant(bookingAuthorization.paymentAuthorizationAcceptedAt) : "Not recorded (legacy booking)"}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="mt-2 text-sm text-muted">No booking-level authorization evidence available for this visit.</p>
        )}
      </div>

      <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
        <h2 className="text-sm font-semibold text-foreground">Review request</h2>
        <p className="mt-1 text-xs text-muted">
          {visit.status === "completed"
            ? "Suppress the automated review request for this specific visit (e.g. a problem/unhappy cleaning)."
            : "Available once this visit is completed."}
        </p>
        <ActionForm action={setReviewRequestSuppressedAction} className="mt-2">
          <input type="hidden" name="serviceVisitId" value={visitId} />
          <input type="hidden" name="suppressed" value={(!visit.reviewRequestSuppressed).toString()} />
          <button type="submit" className="rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-background-alt">
            {visit.reviewRequestSuppressed ? "Remove suppression" : "Suppress review request"}
          </button>
        </ActionForm>
        {visit.reviewRequestSuppressed && <p className="mt-1 text-xs text-red-600">Currently suppressed.</p>}
      </div>

      {notifications.length > 0 && (
        <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold text-foreground">Notifications</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {notifications.map((n) => (
              <li key={n.id} className="rounded-lg border border-border p-3">
                <p className="text-foreground">
                  <span className="font-medium">{n.notificationType.replace(/_/g, " ")}</span> · {n.channel} · {n.state}
                </p>
                <p className="text-xs text-muted">
                  Scheduled {formatInstant(n.scheduledSendAt.toISOString())}
                  {n.sentAt ? ` · Sent ${formatInstant(n.sentAt.toISOString())}` : ""}
                  {n.retryCount > 0 ? ` · ${n.retryCount} attempt${n.retryCount === 1 ? "" : "s"}` : ""}
                </p>
                {n.failureReason && <p className="text-xs text-red-600">{n.failureReason}</p>}
                {n.state === "failed" && (
                  <ActionForm action={retryNotificationAction} className="mt-2">
                    <input type="hidden" name="notificationId" value={n.id} />
                    <button type="submit" className="rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-background-alt">
                      Retry
                    </button>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
        <h2 className="text-sm font-semibold text-foreground">History</h2>
        {events.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No history yet.</p>
        ) : (
          <ol className="mt-3 space-y-2 text-sm">
            {events.map((event) => (
              <li key={event.id} className="text-foreground">
                <span className="font-medium">{event.eventType.replace(/_/g, " ")}</span>{" "}
                <span className="text-muted">{formatInstant(event.occurredAt)}</span>
                {event.actor && <span className="text-muted"> · {event.actor}</span>}
              </li>
            ))}
          </ol>
        )}
      </div>

      {visit.prepaidPackageId && (
        <p className="mt-6 text-sm">
          <Link href={`/admin/packages/${visit.prepaidPackageId}`} className="font-medium text-secondary hover:underline">
            View package →
          </Link>
        </p>
      )}
    </div>
  );
}
