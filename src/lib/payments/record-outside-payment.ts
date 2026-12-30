import { roundToCents } from "@/lib/pricing/money";
import type { SchedulingRepository } from "@/lib/scheduling/repository";
import { InvalidVisitStateError } from "@/lib/scheduling/errors";
import { evaluateOutsidePaymentEligibility } from "./outside-payment-eligibility";
import { assertVisitNotAlreadySettled } from "./settlement-guard";
import { issueDocumentsForVisitPayment } from "@/lib/invoicing/issue-documents-for-visit-payment";

export interface RecordOutsidePaymentInput {
  serviceVisitId: string;
  paymentMethodType: "zelle" | "cash";
  /** Read-only service amount the owner is confirming — must match confirmed pricing or frozen booking. */
  serviceAmount: number;
  taxAmount: number;
  tipAmount: number;
  totalReceived: number;
  /** Calendar date (YYYY-MM-DD) in America/Chicago — never future. */
  paymentReceivedOn: string;
  externalPaymentReference: string | null;
  privateNote: string | null;
  /** Required when entered tax differs from a previously saved tax calculation on the payment row. */
  taxManualReason: string | null;
  /** Required when the visit is not yet completed. */
  confirmCompleted: boolean;
  /** Final confirmation the owner already received the money. */
  confirmReceived: boolean;
  actorAdminUserId: string;
  actorRole: string;
  isOwner: boolean;
  booking: {
    calculatedTotal: number | null;
    bookingType: string | null;
    frequency: string | null;
  } | null;
}

export interface RecordOutsidePaymentResult {
  paymentId: string;
  alreadyRecorded: boolean;
  documentsStatus: "issued" | "deferred" | "failed";
}

function chicagoToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function parseChicagoDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new InvalidVisitStateError("Enter the date received as YYYY-MM-DD (America/Chicago).");
  }
  return value;
}

/**
 * Owner-only Record Outside Payment (CP-24). Never charges Stripe, never
 * enqueues customer emails/texts/reminders/review requests. All durable
 * writes happen inside record_outside_visit_payment_with_audit — this
 * module validates inputs, enforces owner RBAC at the app layer, and
 * best-effort issues silent invoice/receipt documents afterward without
 * ever rolling back a committed payment.
 */
export async function recordOutsidePayment(
  repo: SchedulingRepository,
  input: RecordOutsidePaymentInput
): Promise<RecordOutsidePaymentResult> {
  if (!input.isOwner) {
    throw new InvalidVisitStateError("Only an owner admin can record an outside payment.");
  }
  if (!input.confirmReceived) {
    throw new InvalidVisitStateError("Confirm that you have already received this payment.");
  }

  const serviceAmount = roundToCents(input.serviceAmount);
  const taxAmount = roundToCents(input.taxAmount);
  const tipAmount = roundToCents(input.tipAmount);
  const totalReceived = roundToCents(input.totalReceived);

  if (![serviceAmount, taxAmount, tipAmount, totalReceived].every((n) => Number.isFinite(n) && n >= 0)) {
    throw new InvalidVisitStateError("Amounts must be zero or positive.");
  }
  if (roundToCents(serviceAmount + taxAmount + tipAmount) !== totalReceived) {
    throw new InvalidVisitStateError(
      `Service + tax + tip must equal total received ($${serviceAmount.toFixed(2)} + $${taxAmount.toFixed(2)} + $${tipAmount.toFixed(2)} ≠ $${totalReceived.toFixed(2)}).`
    );
  }

  const paymentReceivedOn = parseChicagoDate(input.paymentReceivedOn);
  if (paymentReceivedOn > chicagoToday()) {
    throw new InvalidVisitStateError("Date received cannot be in the future (America/Chicago).");
  }

  const visit = await repo.findServiceVisitById(input.serviceVisitId);
  if (!visit) {
    throw new InvalidVisitStateError(`service_visit ${input.serviceVisitId} not found`);
  }

  const [pricing, payment] = await Promise.all([
    repo.findServiceVisitPricingByVisitId(input.serviceVisitId),
    repo.findServiceVisitPaymentByVisitId(input.serviceVisitId),
  ]);

  // Idempotent double-tap: an identical outside settlement already on the
  // row returns success without re-entering eligibility (which would otherwise
  // report already_settled).
  if (
    payment &&
    payment.status === "paid" &&
    payment.taxSource === "manual" &&
    payment.paymentMethodType === input.paymentMethodType &&
    roundToCents(payment.approvedAmount) === serviceAmount &&
    roundToCents(payment.taxAmount ?? -1) === taxAmount &&
    roundToCents(payment.tipAmount ?? -1) === tipAmount &&
    roundToCents(payment.totalAmount ?? -1) === totalReceived &&
    payment.paymentReceivedOn === paymentReceivedOn
  ) {
    return { paymentId: payment.id, alreadyRecorded: true, documentsStatus: "deferred" };
  }

  const eligibility = evaluateOutsidePaymentEligibility({
    isOwner: input.isOwner,
    visit,
    pricing,
    payment,
    booking: input.booking,
  });
  if (!eligibility.eligible || eligibility.serviceAmount == null) {
    throw new InvalidVisitStateError(eligibilityMessage(eligibility.reason));
  }
  if (serviceAmount !== eligibility.serviceAmount) {
    throw new InvalidVisitStateError(
      `Service amount must be $${eligibility.serviceAmount.toFixed(2)} (confirmed pricing or verified booking total) — it cannot be edited.`
    );
  }
  if (eligibility.needsCompletionConfirmation && !input.confirmCompleted) {
    throw new InvalidVisitStateError("Confirm that this cleaning was completed.");
  }

  assertVisitNotAlreadySettled({ visit, pricing, payment }, "record an outside payment");

  if (
    payment?.taxAmount != null &&
    roundToCents(payment.taxAmount) !== taxAmount &&
    (!input.taxManualReason || !input.taxManualReason.trim())
  ) {
    throw new InvalidVisitStateError(
      "Enter a reason when the tax collected differs from the previously saved tax calculation."
    );
  }

  const idempotencyKey = `outside-payment:${input.serviceVisitId}:v1`;

  const result = await repo.recordOutsideVisitPaymentWithAudit({
    serviceVisitId: input.serviceVisitId,
    actorAdminUserId: input.actorAdminUserId,
    paymentMethodType: input.paymentMethodType,
    serviceAmount,
    taxAmount,
    tipAmount,
    totalReceived,
    paymentReceivedOn,
    externalPaymentReference: input.externalPaymentReference,
    privateNote: input.privateNote,
    taxManualReason: input.taxManualReason,
    confirmCompleted: eligibility.needsCompletionConfirmation ? true : input.confirmCompleted,
    idempotencyKey,
  });

  // Documents are silent + idempotent when available. Failure never rolls
  // back the already-committed payment (CP-24B may refine document status UX).
  let documentsStatus: RecordOutsidePaymentResult["documentsStatus"] = "deferred";
  try {
    await issueDocumentsForVisitPayment(repo, result.record);
    documentsStatus = "issued";
  } catch (error) {
    console.error(`[payments] CP-24 document issue failed for payment ${result.record.id}:`, error);
    documentsStatus = "failed";
  }

  return {
    paymentId: result.record.id,
    alreadyRecorded: result.alreadyRecorded,
    documentsStatus,
  };
}

function eligibilityMessage(reason: string | null): string {
  switch (reason) {
    case "not_owner":
      return "Only an owner admin can record an outside payment.";
    case "cancelled":
      return "Cancelled visits cannot receive an outside payment.";
    case "unconfirmed_request":
      return "Unconfirmed visit requests cannot receive an outside payment.";
    case "prepaid":
    case "recurring":
    case "booking_type_blocked":
      return "Outside payment is not available for prepaid or recurring visits.";
    case "no_booking":
    case "booking_price_missing":
      return "A verified booking price is required before recording an outside payment.";
    case "pending_customer_approval":
      return "Resolve the pending customer pricing approval before recording an outside payment.";
    case "revision_in_progress":
      return "A pricing revision is in progress — finish or cancel it before recording an outside payment.";
    case "ambiguous_adjustments":
      return "Unresolved pricing adjustments/credits must be cleared before recording an outside payment.";
    case "already_settled":
      return "This visit is already paid or refunded.";
    case "stripe_in_flight":
      return "A Stripe payment is in progress — outside payment is blocked until that attempt finishes or fails.";
    default:
      return "This visit is not eligible for an outside payment.";
  }
}
