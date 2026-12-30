import type { AddOnId, CalculationInput, CleaningType, FrequencyId } from "@/lib/pricing/types";
import type {
  CalendarDate,
  FeeAssessmentState,
  FeeType,
  PackageAmendmentApprovalState,
  PackageAmendmentPaymentState,
  PackageVisitPlanStatus,
  PaymentMethodType,
  RecurringCadence,
  RecurringScheduleStatus,
  RecurringScopeVersionStatus,
  RecurringVisitPlanHistoryChangeReason,
  RecurringVisitPlanStatus,
  ServiceVisitNotificationChannel,
  ServiceVisitNotificationState,
  ServiceVisitNotificationType,
  ServiceVisitPaymentStatus,
  ServiceVisitPricingPaymentStatus,
  ServiceVisitPricingPriceStatus,
  ServiceVisitStatus,
  TaxTransactionStatus,
  TimeOfDay,
  TipSelectionType,
} from "./types";

export interface CleanerRow {
  id: string;
  name: string;
  active: boolean;
}

export interface CleanerAvailabilityRuleRow {
  id: string;
  cleanerId: string;
  dayOfWeek: number;
  startTime: TimeOfDay;
  endTime: TimeOfDay;
  active: boolean;
}

export interface CleanerAvailabilityExceptionRow {
  id: string;
  cleanerId: string;
  exceptionDate: CalendarDate;
  type: "unavailable_all_day" | "custom_hours";
  startTime: TimeOfDay | null;
  endTime: TimeOfDay | null;
}

export interface SchedulingDayOverrideRow {
  id: string;
  overrideDate: CalendarDate;
  type: "closed_all_day" | "partial_block";
  blockStartTime: TimeOfDay | null;
  blockEndTime: TimeOfDay | null;
}

/** An active (unassigned_at IS NULL) assignment, as needed by the availability engine — already resolved to a specific cleaner + confirmed UTC instants + the buffer in effect for that assignment. */
export interface ActiveAssignmentIntervalRow {
  cleanerId: string;
  confirmedStartAt: Date;
  confirmedEndAt: Date;
  turnaroundBufferMinutes: number;
}

export interface ServiceVisitRow {
  id: string;
  customerId: string;
  quoteRequestId: string | null;
  bookingOrderId: string | null;
  prepaidPackageId: string | null;
  recurringScheduleId: string | null;
  visitNumber: number | null;
  cleaningType: CleaningType | null;
  frequency: FrequencyId | null;
  status: ServiceVisitStatus;
  requestedStartAt: Date | null;
  confirmedAt: Date | null;
  confirmedStartAt: Date | null;
  confirmedEndAt: Date | null;
  estimatedLaborMinutes: number | null;
  estimatedServiceMinutes: number | null;
  recommendedCleanerCount: number | null;
  turnaroundBufferMinutes: number | null;
  timezone: string;
  workFinishedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  serviceAddressLine1: string | null;
  serviceAddressLine2: string | null;
  serviceCity: string | null;
  serviceState: string | null;
  serviceAddressIdentity: string | null;
  /** Admin override: when true, completing this visit never enqueues a review_request. Never set automatically. */
  reviewRequestSuppressed: boolean;
}

export interface NewServiceVisitRow {
  customerId: string;
  quoteRequestId: string | null;
  bookingOrderId: string | null;
  prepaidPackageId: string | null;
  recurringScheduleId: string | null;
  visitNumber: number | null;
  cleaningType: CleaningType | null;
  frequency: FrequencyId | null;
  requestedStartAt: Date | null;
  timezone: string;
  serviceAddressLine1: string | null;
  serviceAddressLine2: string | null;
  serviceCity: string | null;
  serviceState: string | null;
  serviceAddressIdentity: string | null;
}

export interface RecurringScheduleRow {
  id: string;
  customerId: string;
  bookingOrderId: string | null;
  prepaidPackageId: string | null;
  cadence: RecurringCadence;
  preferredDayOfWeek: number;
  preferredStartTime: TimeOfDay;
  timezone: string;
  status: RecurringScheduleStatus;
  effectiveFrom: CalendarDate;
  effectiveUntil: CalendarDate | null;
  supersedesId: string | null;
}

export interface NewRecurringScheduleRow {
  customerId: string;
  bookingOrderId: string | null;
  prepaidPackageId: string | null;
  cadence: RecurringCadence;
  preferredDayOfWeek: number;
  preferredStartTime: TimeOfDay;
  timezone: string;
  effectiveFrom: CalendarDate;
  supersedesId: string | null;
}

export interface PackageVisitPlanRow {
  id: string;
  prepaidPackageId: string;
  visitNumber: number;
  plannedDate: CalendarDate;
  plannedStartTime: TimeOfDay;
  status: PackageVisitPlanStatus;
  serviceVisitId: string | null;
  generatedFromRecurringScheduleId: string | null;
  /** Nullable, unique link to this visit's row in the universal recurring_visit_plans calendar — see sync-linked-recurring-package-plan.ts. Null for packages scheduled before this linkage existed. */
  recurringVisitPlanId: string | null;
}

export interface NewPackageVisitPlanRow {
  prepaidPackageId: string;
  visitNumber: number;
  plannedDate: CalendarDate;
  plannedStartTime: TimeOfDay;
  generatedFromRecurringScheduleId: string | null;
}

export interface PrepaidPackageRow {
  id: string;
  customerId: string;
  bookingOrderId: string;
  frequency: RecurringCadence;
  purchasedVisitCount: number;
  remainingVisitCount: number;
  /**
   * The pre-tax package principal actually charged (the discounted
   * Checkout line-item subtotal) — Stripe Tax is NOT included here, see
   * taxAmount below. This is the immutable snapshot cancellation refunds
   * must be computed from (packageTotalPaid × remainingVisitCount /
   * purchasedVisitCount), never re-derived from current pricing and never
   * combined with tax. See refund-prepaid-package.ts. Optional here
   * (rather than on every existing PrepaidPackageRow fixture across this
   * codebase's many pre-existing scheduling tests, which have nothing to
   * do with refunds) — refund-prepaid-package.ts treats a missing value
   * as a data-integrity error, never silently defaults it.
   */
  packageTotalPaid?: number;
  /** The real Stripe Tax collected on this purchase, an immutable historical fact — null means "never recorded" (purchased before this field existed, or TAX_MODE was disabled), distinct from a genuine 0. Never part of packageTotalPaid; refund-prepaid-package.ts's principal-refund math must never include it. */
  taxAmount?: number | null;
  /** The exact Stripe-settled total (packageTotalPaid + taxAmount) for this purchase, persisted directly from Stripe's own amount_total — the authoritative cross-check, not a value computed by addition at read time. Null for the same legacy reasons as taxAmount. */
  totalAmountPaid?: number | null;
  /** The committed Stripe Tax transaction id for this purchase, if any was recorded at activation. */
  stripeTaxTransactionId?: string | null;
  /** The actual per-visit price charged at purchase (prepaid_packages.effective_price_per_visit) — a historical fact, used as the basis for a package amendment's "old value," never re-derived from the pricing engine (which could drift from what was actually paid if config changed since purchase). */
  effectivePricePerVisit: number;
  status: "active" | "completed" | "cancelled";
  /** Used to pick the oldest active package first when resolving which package a newly-scheduled recurring visit should draw a credit from (see findActivePrepaidPackageForCustomer / schedule-recurring-visit-plan.ts). */
  purchasedAt: Date;
  /** Set only on cancellation — the exact dollar amount refunded to the original payment method for unused visit credits (0 when all purchased visits had already been completed). Optional for the same pre-existing-fixture reason as packageTotalPaid; refund-prepaid-package.ts treats a missing value as 0 (not yet refunded), same as the DB column's own default. */
  refundedAmount?: number;
  /** Set once, at cancellation — the proportional share of taxAmount refunded for unused visit credits (taxAmount * remaining/purchased). 0 when taxAmount was null at purchase or nothing was refunded — see refund-prepaid-package.ts and 20260920100000's migration comment for why this is never combined with refundedAmount in the eligibility/bounds math. */
  refundedTaxAmount?: number;
  /** The exact amount Stripe actually refunded (refundedAmount + refundedTaxAmount as ONE combined Stripe refund), read directly from Stripe's own refund response — never derived by addition at read time. Null when nothing was refunded yet, or for a package cancelled before this field existed (its refundedAmount alone is the complete historical fact for that cancellation). */
  totalRefundedAmount?: number | null;
  refundedAt?: Date | null;
  cancelledAt?: Date | null;
  cancellationReason?: string | null;
}

export type TaxReversalReconciliationTargetType = "service_visit_payment" | "prepaid_package";
export type TaxReversalReconciliationStatus = "pending" | "succeeded" | "failed";
export type TaxReversalReconciliationMode = "full" | "partial";

/** Durable recovery record for one refund event's owed Stripe Tax reversal — see 20260914090300_create_tax_reversal_reconciliations.sql and attempt-tax-reversal.ts. */
export interface NewTaxReversalReconciliationRow {
  targetEntityType: TaxReversalReconciliationTargetType;
  targetEntityId: string;
  originalTransactionId: string;
  intendedAmount: number;
  mode: TaxReversalReconciliationMode;
}

export interface TaxReversalReconciliationRow extends NewTaxReversalReconciliationRow {
  id: string;
  status: TaxReversalReconciliationStatus;
  stripeReversalId: string | null;
  failureMessage: string | null;
  retryCount: number;
  createdAt: Date;
  lastAttemptedAt: Date | null;
  succeededAt: Date | null;
}

export interface ServiceFeeAssessmentRow {
  id: string;
  serviceVisitId: string;
  feeType: FeeType;
  amount: number;
  policyVersion: string;
  reason: string | null;
  state: FeeAssessmentState;
  /** Set exactly once, only on a successful collection — see collect_service_fee_assessment_with_audit. 'stripe_card' is schema-ready but has no live caller yet (no off-session Stripe charge capability exists in this milestone). */
  collectionMethod?: "zelle" | "cash" | "stripe_card" | null;
  externalPaymentReference?: string | null;
  stripePaymentIntentId?: string | null;
  collectedAt?: Date | null;
}

/** Persisted charge.dispute.created/.updated/.closed fact — see 20260914090600_create_stripe_disputes.sql. Deliberately separate from ServiceVisitPaymentRow: a dispute must never make a paid visit look refunded/unpaid. */
export interface StripeDisputeRow {
  id: string;
  stripeDisputeId: string;
  stripeChargeId: string;
  stripePaymentIntentId: string | null;
  serviceVisitPaymentId: string | null;
  serviceVisitId: string | null;
  amount: number;
  currency: string;
  /** Free text, not a closed enum — Stripe's own SDK type has a forward-compatibility fallback for values it may add. Also represents the outcome (won/lost) — Stripe exposes no separate outcome field. */
  disputeStatus: string;
  reason: string | null;
  stripeCreatedAt: Date;
  lastStripeEventId: string;
  lastStripeEventCreatedAt: Date;
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewStripeDisputeEventRow {
  stripeDisputeId: string;
  stripeChargeId: string;
  stripePaymentIntentId: string | null;
  amount: number;
  currency: string;
  disputeStatus: string;
  reason: string | null;
  stripeCreatedAt: Date;
  stripeEventId: string;
  stripeEventCreatedAt: Date;
  isClosed: boolean;
}

// -- Phase I: invoices / receipts -------------------------------------------

export type InvoiceSourceType = "service_visit" | "prepaid_package";
export type InvoicePaymentStatus = "unpaid" | "paid" | "partially_paid" | "void";

/** A single priced add-on line as it appears on an invoice — mirrors pricing/add-ons.ts's PricedAddOnResult shape exactly (id/label/amount/pricingKind), copied rather than imported to keep the scheduling domain free of a dependency on the (not-yet-wired-into-production) pricing engine module. */
export interface InvoiceAddOnLine {
  id: string;
  label: string;
  amount: number;
  pricingKind: "fixed" | "starting_at";
}

/** A single admin-entered custom charge or discount/credit line as it appears on an invoice — see CustomPricingAdjustment, the service_visit_pricing-side shape this is snapshotted from at issuance. */
export interface InvoiceCustomAdjustmentLine {
  description: string;
  amount: number;
}

/**
 * The approved financial snapshot for a settled service visit or prepaid
 * package purchase — every field below (all but paymentStatus/voidAt/
 * voidReason/updatedAt) is frozen at issuance by the DB's protect_invoice_facts
 * trigger. Deliberately excludes tip: an invoice documents what the SERVICE
 * costs (subtotal + tax), never the voluntary gratuity, which appears only
 * on the linked ReceiptRow (tipPaid) — see build-service-visit-invoice-input.ts.
 * See 20260914090800_create_invoice_receipt_documents.sql.
 */
export interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  sourceType: InvoiceSourceType;
  serviceVisitId: string | null;
  prepaidPackageId: string | null;
  serviceVisitPricingId: string | null;
  serviceFeeAssessmentId: string | null;
  customerId: string;
  customerDisplayName: string;
  description: string;
  serviceAddressLine1: string | null;
  serviceAddressLine2: string | null;
  serviceCity: string | null;
  serviceState: string | null;
  serviceZip: string | null;
  serviceDate: CalendarDate | null;
  cleaningType: string | null;
  issueDate: Date;
  currency: string;
  baseAmount: number;
  roomAdjustmentsAmount: number;
  addOnsAmount: number;
  addOnsDetail: InvoiceAddOnLine[];
  travelAmount: number;
  suppliesAmount: number;
  customChargesAmount: number;
  customChargesDetail: InvoiceCustomAdjustmentLine[];
  discountAmount: number;
  discountDescription: string | null;
  discountDetail: InvoiceCustomAdjustmentLine[];
  cancellationFeeAmount: number;
  taxAmount: number;
  subtotalAmount: number;
  totalAmount: number;
  pricingSnapshot: Record<string, unknown> | null;
  paymentStatus: InvoicePaymentStatus;
  voidAt: Date | null;
  voidReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Input to issue_invoice() — see SchedulingRepository.issueInvoice. */
export type NewInvoiceInput = Omit<InvoiceRow, "id" | "invoiceNumber" | "issueDate" | "paymentStatus" | "voidAt" | "voidReason" | "createdAt" | "updatedAt">;

export type ReceiptSourceType = "visit_payment" | "cancellation_fee" | "prepaid_package";

/**
 * The actual settled money-movement fact for one payment event — fully
 * immutable after creation (no update path exists at all, DB-enforced).
 * Later refunds/disputes against this same money remain visible on their
 * own existing source-of-truth rows (ServiceVisitPaymentRow.refundedAmount,
 * PrepaidPackageRow.refundedAmount, StripeDisputeRow) — see
 * get-receipt-detail.ts, which joins those live rather than duplicating
 * their state here.
 */
export interface ReceiptRow {
  id: string;
  receiptNumber: string;
  invoiceId: string;
  customerId: string;
  sourceType: ReceiptSourceType;
  serviceVisitPaymentId: string | null;
  serviceFeeAssessmentId: string | null;
  prepaidPackageId: string | null;
  paymentTimestamp: Date;
  amountPaid: number;
  taxPaid: number;
  tipPaid: number;
  paymentMethodDisplay: string;
  stripePaymentIntentId: string | null;
  stripeChargeId: string | null;
  currency: string;
  createdAt: Date;
}

/** Input to issue_receipt() — see SchedulingRepository.issueReceipt. */
export type NewReceiptInput = Omit<ReceiptRow, "id" | "receiptNumber" | "createdAt">;

export interface NewServiceFeeAssessmentRow {
  serviceVisitId: string;
  feeType: FeeType;
  amount: number;
  policyVersion: string;
  reason: string | null;
}

export interface ServiceVisitEventRow {
  serviceVisitId: string;
  eventType:
    | "requested"
    | "confirmed"
    | "rescheduled"
    | "reschedule_requested"
    | "cleaner_assigned"
    | "cleaner_reassigned"
    | "cleaner_unassigned"
    | "cancelled"
    | "completed"
    | "no_access_recorded"
    | "work_finished"
    | "final_total_sent"
    | "visit_pricing_revision_started";
  actor: string | null;
  previousState: Record<string, unknown> | null;
  newState: Record<string, unknown> | null;
  notes: string | null;
}

export interface PackageAmendmentRow {
  id: string;
  prepaidPackageId: string;
  oldCadence: RecurringCadence;
  newCadence: RecurringCadence;
  effectiveFromVisitNumber: number;
  remainingVisitCountAtAmendment: number;
  oldRemainingValue: number;
  newRemainingValue: number;
  valueDifference: number;
  pricingSnapshot: unknown;
  newRecurringScheduleId: string | null;
  reason: string | null;
  approvalState: PackageAmendmentApprovalState;
  paymentState: PackageAmendmentPaymentState;
  initiatedByNote: string | null;
}

export interface NewPackageAmendmentRow {
  prepaidPackageId: string;
  oldCadence: RecurringCadence;
  newCadence: RecurringCadence;
  effectiveFromVisitNumber: number;
  remainingVisitCountAtAmendment: number;
  oldRemainingValue: number;
  newRemainingValue: number;
  valueDifference: number;
  pricingSnapshot: unknown;
  reason: string | null;
  initiatedByNote: string | null;
}

export interface NewPackageVisitPlanHistoryRow {
  packageVisitPlanId: string;
  prepaidPackageId: string;
  visitNumber: number;
  previousPlannedDate: CalendarDate | null;
  previousPlannedStartTime: TimeOfDay | null;
  previousStatus: PackageVisitPlanStatus | null;
  newPlannedDate: CalendarDate;
  newPlannedStartTime: TimeOfDay;
  newStatus: PackageVisitPlanStatus;
  changeReason: "initial_plan" | "manual_single_move" | "cadence_regeneration" | "linked_to_visit";
  packageAmendmentId: string | null;
}

export interface NewServiceVisitNotificationRow {
  /** Null only for notificationType='consent_required' (consent is customer-level and can fire before any real service_visit exists, e.g. a prepaid package before its first visit is scheduled) — see service_visit_notifications_visit_required_unless_consent_request. */
  serviceVisitId: string | null;
  customerId: string;
  notificationType: ServiceVisitNotificationType;
  channel: ServiceVisitNotificationChannel;
  scheduledSendAt: Date;
  idempotencyKey: string;
}

export interface ServiceVisitNotificationRow extends NewServiceVisitNotificationRow {
  id: string;
  state: ServiceVisitNotificationState;
  sentAt: Date | null;
  failureReason: string | null;
  retryCount: number;
  providerMessageId: string | null;
  claimedAt: Date | null;
}


// -- Customer Portal V1: universal recurring_visit_plans -------------------

export interface RecurringVisitPlanRow {
  id: string;
  recurringScheduleId: string;
  customerId: string;
  visitNumber: number;
  plannedDate: CalendarDate;
  plannedStartTime: TimeOfDay;
  status: RecurringVisitPlanStatus;
  serviceVisitId: string | null;
}

export interface NewRecurringVisitPlanRow {
  recurringScheduleId: string;
  customerId: string;
  visitNumber: number;
  plannedDate: CalendarDate;
  plannedStartTime: TimeOfDay;
}

export interface NewRecurringVisitPlanHistoryRow {
  recurringVisitPlanId: string;
  recurringScheduleId: string;
  visitNumber: number;
  previousPlannedDate: CalendarDate | null;
  previousPlannedStartTime: TimeOfDay | null;
  previousStatus: RecurringVisitPlanStatus | null;
  newPlannedDate: CalendarDate;
  newPlannedStartTime: TimeOfDay;
  newStatus: RecurringVisitPlanStatus;
  changeReason: RecurringVisitPlanHistoryChangeReason;
}

// -- Customer Portal V1: recurring_scope_versions ---------------------------

export interface RecurringScopeVersionRow {
  id: string;
  recurringScheduleId: string;
  customerId: string;
  baseCalculationInput: CalculationInput;
  approvedBaseAmount: number | null;
  pricingSnapshot: unknown | null;
  status: RecurringScopeVersionStatus;
  effectiveFromVisitNumber: number;
  supersedesId: string | null;
  requestedBy: string | null;
  reason: string | null;
}

export interface NewRecurringScopeVersionRow {
  recurringScheduleId: string;
  customerId: string;
  baseCalculationInput: CalculationInput;
  approvedBaseAmount: number | null;
  pricingSnapshot: unknown | null;
  effectiveFromVisitNumber: number;
  supersedesId: string | null;
  requestedBy: string | null;
  reason: string | null;
}

// -- Customer Portal V1: service_visit_pricing ------------------------------

export type CustomPricingAdjustmentType = "custom_charge" | "custom_discount";

/**
 * One admin-entered custom charge or discount/credit on a visit's Final
 * Scope — see service_visit_pricing.custom_adjustments and
 * 20260926100000_add_custom_pricing_adjustments.sql. `amount` is always a
 * positive magnitude regardless of type; whether it adds to or subtracts
 * from the total is entirely determined by `type`, never by a signed
 * number — admins never enter a negative amount for a discount.
 */
export interface CustomPricingAdjustment {
  id: string;
  type: CustomPricingAdjustmentType;
  description: string;
  amount: number;
  addedByAdminUserId: string;
  addedByRole: string;
  addedAt: Date;
}

export interface NewServiceVisitPricingRow {
  serviceVisitId: string;
  pricingVersion: string;
  pricingSnapshot: unknown;
  baseAmount: number;
  addOnIds: AddOnId[];
  addOnAmount: number;
  /** Optional — a caller that doesn't manage custom adjustments (recurring auto-scheduling, add-on requests, and every pre-existing test fixture) omits these and gets the correct "no adjustments" default, exactly its pre-existing behavior. estimateVisitPricing() always passes real values, read from the existing row, so nothing already-persisted is ever dropped by omission elsewhere. */
  customAdjustments?: CustomPricingAdjustment[];
  customChargeAmount?: number;
  customDiscountAmount?: number;
  totalAmount: number;
  amountDueFromCustomer: number;
  priceStatus: ServiceVisitPricingPriceStatus;
  requiresCustomerApproval: boolean;
  previouslyApprovedAmount: number | null;
  /** Optional — omitted by every pre-existing caller (recurring auto-scheduling, add-on requests, every pre-existing test fixture) and defaults to 0/preserved-existing, matching the column's own DB default. estimateVisitPricing() always passes `existing?.revisionNumber ?? 0` explicitly, read straight through unchanged (never recomputed here) — only start_visit_pricing_revision() ever increments it. */
  revisionNumber?: number;
}

export interface ServiceVisitPricingRow extends NewServiceVisitPricingRow {
  id: string;
  // Required here (unlike the optional NewServiceVisitPricingRow input) —
  // every real persisted row always has concrete values, defaulting to
  // "no adjustments" rather than ever being absent.
  customAdjustments: CustomPricingAdjustment[];
  customChargeAmount: number;
  customDiscountAmount: number;
  paymentStatus: ServiceVisitPricingPaymentStatus;
  confirmedAt: Date | null;
  confirmedBy: string | null;
  // Required here (unlike the optional NewServiceVisitPricingRow input) —
  // every real persisted row always has a concrete value (0 by column
  // default), never absent.
  revisionNumber: number;
}

// -- Payments V1: service_visit_payments ------------------------------------

export interface NewServiceVisitPaymentRow {
  serviceVisitId: string;
  serviceVisitPricingId: string;
  approvedAmount: number;
  idempotencyKey: string;
}

export interface ServiceVisitPaymentRow {
  id: string;
  serviceVisitId: string;
  serviceVisitPricingId: string;

  approvedAmount: number;
  /** Referral credit reserved for this payment. Omitted on rows created before the column existed. */
  referralCreditAmount?: number;
  tipBasisAmount: number | null;
  tipSelectionType: TipSelectionType | null;
  tipPercentage: number | null;
  tipAmount: number | null;
  taxAmount: number | null;
  totalAmount: number | null;

  tipSelectedAt: Date | null;
  tipConfirmedAt: Date | null;

  taxLocationSnapshot: Record<string, unknown> | null;
  currency: string;

  paymentMethodType: PaymentMethodType | null;

  stripeCustomerId: string | null;
  stripePaymentMethodId: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  stripePaymentIntentId: string | null;

  stripeTaxCalculationId: string | null;
  taxCalculationExpiresAt: Date | null;
  taxTransactionStatus: TaxTransactionStatus;
  stripeTaxTransactionId: string | null;
  taxTransactionFailureCode: string | null;
  taxTransactionFailureMessage: string | null;
  taxTransactionLastAttemptAt: Date | null;

  externalPaymentReference: string | null;

  status: ServiceVisitPaymentStatus;

  idempotencyKey: string;

  failureCode: string | null;
  failureMessage: string | null;

  refundedAmount: number;
  refundedAt: Date | null;
  paidAt: Date | null;

  /**
   * CP-24 outside payment — calendar date the owner received the money
   * (America/Chicago). Distinct from paidAt (system recording timestamp).
   * Null for Stripe-card and the pre-existing Cash/Zelle path.
   */
  paymentReceivedOn?: string | null;
  /** CP-24: 'manual' for outside settlements; 'stripe_tax' when set by Stripe Tax paths; null on legacy rows. */
  taxSource?: "stripe_tax" | "manual" | null;
  taxManualReason?: string | null;
  recordedByAdminUserId?: string | null;
  /** Owner-only private note — never customer-facing. */
  outsidePaymentPrivateNote?: string | null;

  createdAt: Date;
  updatedAt: Date;
}

/** Pre-freeze tip/tax update — only valid while tipConfirmedAt is still null (enforced by the DB trigger; the repository also refuses if the row is already frozen). */
export interface ServiceVisitPaymentTipPatch {
  tipBasisAmount: number;
  tipSelectionType: TipSelectionType;
  tipPercentage: number | null;
  tipAmount: number;
  taxAmount: number;
  totalAmount: number;
  /** Null only when nothing is collectible (approvedAmount + tipAmount === 0) — no Stripe Tax Calculation is created in that case. */
  stripeTaxCalculationId: string | null;
  taxCalculationExpiresAt: Date | null;
  taxLocationSnapshot: Record<string, unknown>;
  referralCreditAmount?: number;
}

/** Freezes the row for the stripe_card rail — sets tipConfirmedAt, so must only be called once per row (the repository enforces via the trigger + a state-guarded WHERE clause). */
export interface ServiceVisitPaymentStripeCardFreezePatch {
  stripeCustomerId: string;
  stripePaymentMethodId: string;
  cardBrand: string | null;
  cardLast4: string | null;
}

/** Freezes the row for an external (zelle/cash) settlement — sets tipConfirmedAt (if not already set) atomically with status='paid'/paid_at, per the two-phase external-payment design (see recordExternalPayment). */
export interface ServiceVisitPaymentExternalSettlementPatch {
  paymentMethodType: Extract<PaymentMethodType, "zelle" | "cash">;
  externalPaymentReference: string | null;
}

export interface ServiceVisitPaymentTaxSyncPatch {
  taxTransactionStatus: TaxTransactionStatus;
  stripeTaxTransactionId?: string | null;
  stripeTaxCalculationId?: string;
  taxCalculationExpiresAt?: Date | null;
  taxTransactionFailureCode?: string | null;
  taxTransactionFailureMessage?: string | null;
}
