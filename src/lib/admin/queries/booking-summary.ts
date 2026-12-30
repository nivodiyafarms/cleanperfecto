import "server-only";

import { isAttributionRecord } from "@/lib/attribution/labels";
import type { AttributionRecord } from "@/lib/attribution/types";
import type { BookingOrderRow } from "@/lib/booking/types";
import { createSupabaseBookingRepository } from "@/lib/booking/supabase-booking-repository";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { PricingSnapshotRow } from "./quotes";
import { extrasLinesFromSnapshot, movePackageLevelOf, type ExtraLine, type PricingSnapshotLike } from "@/lib/quote/extras-lines";
import { formatCleaningServiceLabel } from "@/lib/quote/move-service-label";
import { SERVICES } from "@/lib/services";
import type { MoveDirection, MovePackageLevel } from "@/lib/pricing/types";
import { createSupabaseSchedulingRepository } from "@/lib/scheduling/supabase-scheduling-repository";
import {
  resolveAmountToCollect,
  type AmountToCollectDisplay,
  type ResolveAmountToCollectInput,
  resolveAdminListPriceDisplay,
  resolveAdminPricingBreakdown,
  resolveFinalScopeEstimateCopy,
  resolvePrepaidPackageSummary,
  resolveRecurringFrequencyDisplay,
  resolveRecurringPlanSummary,
  type AdminListPriceDisplay,
  type AdminPricingBreakdown,
  type FinalScopeEstimateCopy,
  type PrepaidPackageSummaryDisplay,
  type RecurringPlanSummaryDisplay,
} from "@/lib/admin/financial-visibility";

/**
 * Cleaning-type display label: returns the proper service name from SERVICES
 * (e.g. "Move-In/Move-Out Cleaning") rather than raw enum values ("move").
 * Prefer formatCleaningServiceLabel when move direction/level are known.
 */
export function getCleaningTypeLabel(cleaningType: string | null): string {
  if (!cleaningType) return "—";
  const service = SERVICES.find((s) => s.id === cleaningType);
  return service?.name ?? cleaningType;
}

/**
 * Booking type classification for display purposes.
 * PR #36 scope: only one_time and agreed_quote have verified financial displays.
 * recurring and prepaid_package preserve existing production behavior.
 */
export type BookingTypeKind =
  | "one_time"
  | "recurring"
  | "prepaid_package"
  | "agreed_quote"
  | "unknown";

/**
 * Frequency label: converts frequency enum values to customer-facing text.
 */
export function getFrequencyLabel(frequency: string | null): string {
  switch (frequency) {
    case "one_time":
      return "One-time";
    case "weekly":
      return "Weekly";
    case "biweekly":
      return "Every 2 weeks";
    case "every_4_weeks":
      return "Every 4 weeks";
    default:
      return frequency ?? "—";
  }
}

/**
 * Property type label from pricing snapshot input.
 */
export function getPropertyTypeLabel(propertyKind: string | null | undefined): string {
  switch (propertyKind) {
    case "home":
      return "Home";
    case "apartment":
      return "Apartment";
    case "airbnb":
      return "Airbnb";
    case "commercial":
      return "Commercial";
    default:
      return propertyKind ?? "—";
  }
}

/**
 * Condition label from pricing snapshot input.
 */
export function getConditionLabel(condition: string | null | undefined): string {
  switch (condition) {
    case "light":
      return "Light";
    case "moderate":
      return "Moderate";
    case "heavy":
      return "Heavy";
    case "extensive":
      return "Extensive";
    default:
      return condition ?? "—";
  }
}

/**
 * Size tier label from pricing snapshot input.
 */
export function getSizeTierLabel(sizeTier: string | null | undefined): string {
  switch (sizeTier) {
    case "studio_1ba":
      return "Studio / 1 Bath";
    case "1br_1ba":
      return "1 Bedroom / 1 Bath";
    case "2br_2ba":
      return "2 Bedroom / 2 Bath";
    case "3br_2ba":
      return "3 Bedroom / 2 Bath";
    case "4br_plus":
      return "4+ Bedrooms";
    default:
      return sizeTier ?? "—";
  }
}

/** Summary of pricing info extracted from booking/quote data */
export interface BookingSummaryData {
  /** Customer name */
  customerName: string;
  /** Customer email */
  customerEmail: string | null;
  /** Customer phone */
  customerPhone: string | null;
  /** Quote ID for linking */
  quoteRequestId: string | null;
  /** Customer message from quote */
  customerMessage: string | null;
  /** How the customer heard about us (quote lead_source) */
  leadSource: string | null;
  /** Optional lead_source_detail */
  leadSourceDetail: string | null;
  /** First-touch marketing attribution from booking_orders (preferred) or quote_requests */
  attribution: AttributionRecord | null;

  /** Cleaning type label (e.g. "Move-Out Cleaning — Complete (…)") */
  cleaningTypeLabel: string;
  /** Frequency label (e.g. "One-time", "Weekly") */
  frequencyLabel: string;
  /** Move package level if applicable */
  movePackageLevel: "basic" | "complete" | null;
  /** Move direction when cleaning type is move */
  moveDirection: MoveDirection | null;

  /** Property type label */
  propertyTypeLabel: string;
  /** Bedroom count */
  bedrooms: number | null;
  /** Full bathroom count */
  fullBathrooms: number | null;
  /** Half bathroom count (including 0) */
  halfBathrooms: number | null;
  /** Square footage */
  squareFeet: number | null;
  /** Condition label */
  conditionLabel: string;

  /** Service address - full formatted string (includes ZIP) */
  serviceAddress: string | null;
  /** Service city */
  serviceCity: string | null;
  /** Service state */
  serviceState: string | null;
  /** Service ZIP */
  serviceZip: string | null;

  /** Original quoted range lower bound */
  quotedRangeLower: number | null;
  /** Original quoted range upper bound */
  quotedRangeUpper: number | null;
  /**
   * Booked total (from booking_orders.calculated_total).
   * PR #36 scope: Only populated for verified one-time and agreed-quote bookings.
   * For recurring/prepaid, this is null to preserve existing production behavior.
   */
  bookedTotal: number | null;
  /** First-cleaning discount amount applied */
  firstCleaningDiscount: number | null;
  /** First-cleaning discount percentage */
  firstCleaningDiscountPercent: number | null;
  /** Discount program used */
  discountProgram: string | null;

  /** Complete Move package upgrade price if applicable */
  moveCompleteUpgrade: number | null;
  /** Add-ons/extras with pricing info from booking snapshot (what was actually booked) */
  bookedExtras: ExtraLine[];
  /** Add-ons/extras from original quote snapshot (for comparison when different) */
  originalQuotedExtras: ExtraLine[];
  /**
   * Whether booked selections differ from the original quote — extras and/or
   * Move Basic↔Complete level (Complete is a service level, not an extras line).
   */
  extrasChanged: boolean;

  /** Is this a prepaid package visit? */
  isPrepaidPackage: boolean;
  /** Is this a recurring booking (not prepaid)? */
  isRecurring: boolean;
  /** Is this an agreed quote booking? */
  isAgreedQuote: boolean;
  /** Booking type classification */
  bookingTypeKind: BookingTypeKind;
  /** Number of visits in package */
  visitCount: number | null;

  /** Visit number within package or recurring schedule */
  visitNumber: number | null;

  /** Internal calculated estimate (from pricing engine, before rounding to customer-facing range) */
  internalCalculatedEstimate: number | null;

  /**
   * Booking order loaded for this summary — callers that also need the order
   * (authorization evidence, quantified add-on defaults) must reuse this
   * instead of issuing a second findBookingOrderById.
   */
  bookingOrder: BookingOrderRow | null;

  /** Prepaid package financial summary when applicable (Batch 2). */
  prepaidSummary: PrepaidPackageSummaryDisplay | null;
  /** Recurring plan financial summary when applicable (Batch 2). */
  recurringSummary: RecurringPlanSummaryDisplay | null;
  /** Inputs and result of the shared resolver, reused by Final Scope and Payment History. */
  collectionInput: ResolveAmountToCollectInput;
  amountToCollect: AmountToCollectDisplay;
  /** Context-specific admin list/summary price wording. */
  listPriceDisplay: AdminListPriceDisplay;
  /** Active recurring scope approved base (subsequent visits). */
  recurringApprovedBaseAmount: number | null;
  /** Confirmed/estimated visit pricing amounts when a row exists. */
  visitPricingSummary: {
    priceStatus: string;
    totalAmount: number;
    amountDueFromCustomer: number;
    paymentStatus: string;
    addOnAmount: number;
    customChargeAmount: number;
  } | null;
  /**
   * Admin-only internal price breakdown from the saved pricing_snapshot.
   * Never exposed to customers.
   */
  pricingBreakdown: AdminPricingBreakdown;
}

/**
 * Fetches booking order by ID with the data needed for BookingSummary.
 * Returns null if the booking order is not found.
 */
export async function getBookingOrderById(bookingOrderId: string): Promise<BookingOrderRow | null> {
  const repo = createSupabaseBookingRepository();
  return repo.findBookingOrderById(bookingOrderId);
}

/** Check if a quote has agreed-quote metadata in its snapshot */
function isAgreedQuoteSnapshot(snapshot: PricingSnapshotRow | null): boolean {
  if (!snapshot) return false;
  const rawSnapshot = snapshot as Record<string, unknown>;
  return rawSnapshot.agreedQuote != null;
}

/** Compare two extras arrays for differences */
function extrasSignature(lines: ExtraLine[]): string {
  return JSON.stringify(
    lines.map((line) => ({
      kind: line.kind,
      label: line.label,
      amount: line.amount,
      quantityLabel: line.quantityLabel,
    })).sort((a, b) => a.label.localeCompare(b.label))
  );
}

/**
 * True when booked selections differ from the original quote:
 * extras lines and/or Move package level (basic vs complete).
 * Display-only change detection — no pricing math.
 */
export function selectionChangedFromSnapshots(
  quoteSnapshot: PricingSnapshotLike | null | undefined,
  bookingSnapshot: PricingSnapshotLike | null | undefined
): boolean {
  if (quoteSnapshot == null || bookingSnapshot == null) return false;
  const extrasDiffer =
    extrasSignature(extrasLinesFromSnapshot(bookingSnapshot)) !==
    extrasSignature(extrasLinesFromSnapshot(quoteSnapshot));
  if (extrasDiffer) return true;
  return movePackageLevelOf(quoteSnapshot) !== movePackageLevelOf(bookingSnapshot);
}

/**
 * Input for resolving booking summary - single named object for clarity.
 */
export interface ResolveBookingSummaryInput {
  visitId: string;
  customerId: string;
  bookingOrderId: string | null;
  quoteRequestId: string | null;
  visitNumber: number | null;
  prepaidPackageId: string | null;
  recurringScheduleId: string | null;
  /** Visit-level data for fallback display */
  cleaningType: string | null;
  frequency: string | null;
  serviceAddressLine1: string | null;
  serviceAddressLine2: string | null;
  serviceCity: string | null;
  serviceState: string | null;
  serviceZip: string | null;
  /**
   * Optional preloaded booking order — when the page already fetched it,
   * pass it here to avoid a duplicate booking_orders query.
   */
  preloadedBookingOrder?: BookingOrderRow | null;
}

/**
 * Final Scope baseline / fallback copy when no service_visit_pricing row
 * exists yet. Batch 2 replaces the opaque "No estimate yet" with
 * context-specific wording (booked / prepaid covered / scheduled / unavailable).
 */
export type FinalScopeBaselineDisplay = FinalScopeEstimateCopy;

export function resolveFinalScopeBaselineDisplay(input: {
  bookedTotal: number | null;
  hasVisitPricing: boolean;
  isPrepaidPackage: boolean;
  isRecurring: boolean;
  recurringApprovedBaseAmount?: number | null;
  packagePaidVerified?: boolean;
}): FinalScopeBaselineDisplay {
  return resolveFinalScopeEstimateCopy(input);
}

/**
 * Determines the booking type classification.
 * Properly checks for null/undefined using nullish coalescing.
 */
export function classifyBookingType(input: {
  bookingType: string | null | undefined;
  frequency: string | null | undefined;
  prepaidPackageId: string | null | undefined;
  recurringScheduleId: string | null | undefined;
  isAgreedQuote: boolean;
}): BookingTypeKind {
  // Prepaid package takes priority over everything else.
  if (input.bookingType === "prepaid_package" || (input.prepaidPackageId != null && input.prepaidPackageId !== "")) {
    return "prepaid_package";
  }

  // Recurring before agreed-quote: an agreed recurring visit must never be
  // treated as a one-time agreed booking for financial display.
  if (
    (input.recurringScheduleId != null && input.recurringScheduleId !== "") ||
    (input.frequency != null && input.frequency !== "one_time")
  ) {
    return "recurring";
  }

  // Agreed quote (one-time only after recurring is ruled out)
  if (input.isAgreedQuote) {
    return "agreed_quote";
  }

  // One-time (has a booking with one_time frequency or no frequency)
  if (input.bookingType != null || input.frequency === "one_time" || input.frequency == null) {
    return "one_time";
  }

  return "unknown";
}

/**
 * Resolves full BookingSummaryData for a service visit.
 *
 * Batch 2: one-time/agreed keep bookedTotal; prepaid and recurring get
 * dedicated financial summaries (package usage / recurring scope). Never
 * invents amounts — only reads saved package, scope, visit-pricing, and
 * booking snapshot facts.
 */
export async function resolveBookingSummaryForVisit(
  input: ResolveBookingSummaryInput
): Promise<BookingSummaryData | null> {
  const supabase = createSupabaseAdminClient();
  const bookingRepo = createSupabaseBookingRepository();
  const schedulingRepo = createSupabaseSchedulingRepository();

  // Fetch customer info - may be missing for edge cases
  const { data: customer, error: customerError } = await supabase
    .from("customers")
    .select("id,name,email,phone")
    .eq("id", input.customerId)
    .maybeSingle();

  if (customerError) {
    throw new Error(`[booking-summary] customer lookup failed: ${customerError.message}`);
  }

  // Continue even if customer not found - we can still show visit/quote info

  let bookingOrder: BookingOrderRow | null =
    input.preloadedBookingOrder !== undefined ? input.preloadedBookingOrder : null;
  let quoteSnapshot: PricingSnapshotRow | null = null;
  let customerMessage: string | null = null;
  let leadSource: string | null = null;
  let leadSourceDetail: string | null = null;
  let quoteZip: string | null = null;
  let quoteAttribution: AttributionRecord | null = null;

  // Fetch booking order if available and not already preloaded
  if (bookingOrder == null && input.bookingOrderId != null) {
    bookingOrder = await bookingRepo.findBookingOrderById(input.bookingOrderId);
  }

  // Fetch quote request for additional details (message, lead source, original quote, ZIP)
  const quoteId = input.quoteRequestId ?? bookingOrder?.quoteRequestId ?? null;
  if (quoteId != null) {
    const { data: quote, error: quoteError } = await supabase
      .from("quote_requests")
      .select(
        "id,message,lead_source,lead_source_detail,pricing_snapshot,display_range_lower,display_range_upper,calculated_total,zip,attribution"
      )
      .eq("id", quoteId)
      .maybeSingle();

    if (quoteError) {
      throw new Error(`[booking-summary] quote_requests lookup failed: ${quoteError.message}`);
    }

    if (quote) {
      customerMessage = quote.message;
      leadSource = (quote.lead_source as string | null) ?? null;
      leadSourceDetail = (quote.lead_source_detail as string | null) ?? null;
      quoteSnapshot = quote.pricing_snapshot as PricingSnapshotRow | null;
      quoteZip = quote.zip as string | null;
      quoteAttribution = isAttributionRecord(quote.attribution) ? quote.attribution : null;
    }
  }

  const attribution =
    (bookingOrder?.attribution && isAttributionRecord(bookingOrder.attribution)
      ? bookingOrder.attribution
      : null) ?? quoteAttribution;

  // Use booking snapshot as primary source (what was actually booked)
  const bookingSnapshot = bookingOrder?.pricingSnapshot ?? null;
  const snapshot = bookingSnapshot ?? quoteSnapshot;
  const snapshotInput = snapshot?.input;
  const snapshotResult = snapshot?.result;

  // Extract extras from booking snapshot (what was booked) and original quote (for comparison)
  const bookedExtras = extrasLinesFromSnapshot(bookingSnapshot);
  const originalQuotedExtras = quoteSnapshot != null ? extrasLinesFromSnapshot(quoteSnapshot) : [];
  // Includes Move Basic↔Complete level changes even when totals/extras match
  const extrasChanged = selectionChangedFromSnapshots(quoteSnapshot, bookingSnapshot);

  // Classify the booking type
  const isAgreedQuote = isAgreedQuoteSnapshot(bookingSnapshot) || isAgreedQuoteSnapshot(quoteSnapshot);
  const frequency = bookingOrder?.frequency ?? input.frequency ?? snapshotInput?.frequency ?? null;

  const bookingTypeKind = classifyBookingType({
    bookingType: bookingOrder?.bookingType ?? null,
    frequency,
    prepaidPackageId: input.prepaidPackageId,
    recurringScheduleId: input.recurringScheduleId,
    isAgreedQuote,
  });

  const isPrepaidPackage = bookingTypeKind === "prepaid_package";
  const isRecurring = bookingTypeKind === "recurring";

  // Get ZIP from booking snapshot input, visit data, or quote
  const serviceZip = snapshotInput?.zip ?? input.serviceZip ?? quoteZip ?? null;

  // Build address string with ZIP - use visit data as fallback
  const addressParts = [
    bookingOrder?.serviceAddressLine1 ?? input.serviceAddressLine1,
    bookingOrder?.serviceAddressLine2 ?? input.serviceAddressLine2,
    bookingOrder?.serviceCity ?? input.serviceCity,
    bookingOrder?.serviceState ?? input.serviceState,
    serviceZip,
  ].filter(Boolean);

  // One-time / agreed: booked total from booking_orders.calculated_total
  // (already the customer booking price / range upper at persist time).
  // Prepaid/recurring: keep bookedTotal null — those use dedicated summaries.
  let bookedTotal: number | null = null;
  if (bookingOrder != null && !isPrepaidPackage && !isRecurring) {
    bookedTotal = bookingOrder.calculatedTotal;
  }

  // Internal calculated estimate (before customer-facing range was applied)
  const internalCalculatedEstimate = snapshotResult?.calculatedTotal ?? null;

  const firstCleaningDiscount =
    snapshotResult?.discountProgram === "first_cleaning" && typeof snapshotResult?.firstCleaningDiscount === "number"
      ? snapshotResult.firstCleaningDiscount
      : null;
  const firstCleaningDiscountPercent =
    snapshotResult?.discountProgram === "first_cleaning" && typeof snapshotResult?.activeFirstCleaningOfferPercent === "number"
      ? snapshotResult.activeFirstCleaningOfferPercent
      : null;

  // Cleaning type - use visit data as fallback
  const cleaningType = bookingOrder?.cleaningType ?? input.cleaningType ?? snapshotInput?.cleaningType ?? null;
  const movePackageLevel: MovePackageLevel | null =
    cleaningType === "move" ? (snapshotInput?.movePackageLevel ?? snapshotResult?.movePackageLevel ?? "basic") : null;
  const moveDirection: MoveDirection | null =
    cleaningType === "move" ? (snapshotInput?.moveDirection ?? snapshotResult?.moveDirection ?? null) : null;

  // Half bathrooms - explicitly include 0 as a valid value
  const halfBathrooms = snapshotInput?.rooms?.halfBathrooms ?? null;

  // Visit pricing + current payment attempt — reused by prepaid/recurring
  // amount-to-collect (referral credit, attempt status). Single lookups.
  const [visitPricingRow, visitPaymentRow] = await Promise.all([
    schedulingRepo.findServiceVisitPricingByVisitId(input.visitId),
    schedulingRepo.findServiceVisitPaymentByVisitId(input.visitId),
  ]);
  const visitPricingSummary =
    visitPricingRow != null
      ? {
          priceStatus: visitPricingRow.priceStatus,
          totalAmount: visitPricingRow.totalAmount,
          amountDueFromCustomer: visitPricingRow.amountDueFromCustomer,
          paymentStatus: visitPricingRow.paymentStatus,
          addOnAmount: visitPricingRow.addOnAmount,
          customChargeAmount: visitPricingRow.customChargeAmount,
        }
      : null;
  const collection = { pricing: visitPricingRow, payment: visitPaymentRow };

  let prepaidSummary: PrepaidPackageSummaryDisplay | null = null;
  if (isPrepaidPackage && input.prepaidPackageId) {
    const pkg = await schedulingRepo.findPrepaidPackageById(input.prepaidPackageId);
    if (pkg) {
      prepaidSummary = resolvePrepaidPackageSummary({
        packageStatus: pkg.status,
        packageTotalPaid: pkg.packageTotalPaid ?? null,
        purchasedVisitCount: pkg.purchasedVisitCount,
        remainingVisitCount: pkg.remainingVisitCount,
        effectivePricePerVisit: pkg.effectivePricePerVisit,
        additionalServicesAmount: visitPricingRow?.amountDueFromCustomer ?? 0,
        collection,
      });
    }
  }

  let recurringApprovedBaseAmount: number | null = null;
  let scheduleCadence: string | null = null;
  let recurringSummary: RecurringPlanSummaryDisplay | null = null;
  if (isRecurring) {
    if (input.recurringScheduleId) {
      const [scope, schedule] = await Promise.all([
        schedulingRepo.findActiveRecurringScopeVersion(input.recurringScheduleId),
        schedulingRepo.findRecurringScheduleById(input.recurringScheduleId),
      ]);
      recurringApprovedBaseAmount = scope?.approvedBaseAmount ?? null;
      scheduleCadence = schedule?.cadence ?? null;
    }
    const displayFrequency = resolveRecurringFrequencyDisplay(frequency, scheduleCadence);
    const thisVisitExtras = visitPricingRow
      ? visitPricingRow.addOnAmount + visitPricingRow.customChargeAmount
      : 0;
    const isScheduleLinked =
      input.recurringScheduleId != null && input.recurringScheduleId !== "";
    recurringSummary = resolveRecurringPlanSummary({
      frequency: displayFrequency,
      visitNumber: input.visitNumber,
      isScheduleLinked,
      firstVisitPrice: bookingOrder?.calculatedTotal ?? null,
      firstVisitDiscount: firstCleaningDiscount,
      regularVisitPrice: recurringApprovedBaseAmount,
      thisVisitExtras,
      // Existing service_visit_pricing total wins over booking/scope fallbacks.
      currentVisitTotal: visitPricingRow?.totalAmount ?? null,
      collection,
    });
  }

  const collectionInput: ResolveAmountToCollectInput = {
    ...collection,
    isPrepaidPackage,
    packagePaidVerified: prepaidSummary?.packagePaidVerified ?? false,
    referencePrice: isRecurring ? (recurringSummary?.currentVisitTotal ?? null) : bookedTotal,
  };
  const amountToCollect = resolveAmountToCollect(collectionInput);

  // Prefer schedule cadence when the visit/booking omitted frequency
  // (generated recurring visits often leave frequency null/one_time).
  const displayFrequency =
    isRecurring ? resolveRecurringFrequencyDisplay(frequency, scheduleCadence) : frequency;

  const quotedRangeLower = bookingOrder?.displayRangeLower ?? snapshotResult?.range?.lower ?? null;
  const quotedRangeUpper = bookingOrder?.displayRangeUpper ?? snapshotResult?.range?.upper ?? null;

  const listPriceDisplay = resolveAdminListPriceDisplay({
    isPrepaidPackage,
    isRecurring,
    packagePaidVerified: prepaidSummary?.packagePaidVerified ?? false,
    bookedTotal,
    quotedRangeLower,
    quotedRangeUpper,
    visitPricing: visitPricingSummary,
    recurringApprovedBaseAmount,
  });

  // Customer booking price for the breakdown: prefer the persisted booking
  // total (already range-upper / resolveCustomerBookingPrice at checkout),
  // else the snapshot's own range upper via the breakdown helper.
  const customerBookingPriceForBreakdown =
    bookingOrder?.calculatedTotal ??
    (isPrepaidPackage || isRecurring ? null : bookedTotal);

  const pricingBreakdown = resolveAdminPricingBreakdown({
    result: snapshotResult ?? null,
    customerBookingPrice: customerBookingPriceForBreakdown,
  });

  return {
    customerName: customer?.name ?? "Unknown customer",
    customerEmail: customer?.email ?? null,
    customerPhone: customer?.phone ?? null,
    quoteRequestId: quoteId,
    customerMessage,
    leadSource,
    leadSourceDetail,
    attribution,

    cleaningTypeLabel: formatCleaningServiceLabel({
      cleaningType,
      moveDirection,
      movePackageLevel,
      includeCompleteNote: true,
    }),
    frequencyLabel: getFrequencyLabel(displayFrequency),
    movePackageLevel,
    moveDirection,

    propertyTypeLabel: getPropertyTypeLabel(snapshotInput?.propertyKind),
    bedrooms: snapshotInput?.rooms?.bedrooms ?? null,
    fullBathrooms: snapshotInput?.rooms?.fullBathrooms ?? null,
    halfBathrooms,
    squareFeet: snapshotInput?.squareFeet ?? null,
    conditionLabel: getConditionLabel(snapshotInput?.condition),

    serviceAddress: addressParts.length > 0 ? addressParts.join(", ") : null,
    serviceCity: bookingOrder?.serviceCity ?? input.serviceCity ?? null,
    serviceState: bookingOrder?.serviceState ?? input.serviceState ?? null,
    serviceZip,

    quotedRangeLower,
    quotedRangeUpper,
    bookedTotal,
    firstCleaningDiscount,
    firstCleaningDiscountPercent,
    discountProgram: snapshotResult?.discountProgram ?? null,

    moveCompleteUpgrade:
      snapshotResult?.movePackageLevel === "complete" && typeof snapshotResult?.moveCompleteUpgrade === "number"
        ? snapshotResult.moveCompleteUpgrade
        : null,
    bookedExtras,
    originalQuotedExtras,
    extrasChanged,

    isPrepaidPackage,
    isRecurring,
    isAgreedQuote,
    bookingTypeKind,
    visitCount: bookingOrder?.visitCount ?? snapshotResult?.visitCount ?? null,

    visitNumber: input.visitNumber,

    internalCalculatedEstimate,

    bookingOrder,
    prepaidSummary,
    recurringSummary,
    collectionInput,
    amountToCollect,
    listPriceDisplay,
    recurringApprovedBaseAmount,
    visitPricingSummary,
    pricingBreakdown,
  };
}

/** Minimal booking info for list views - avoids N+1 queries */
export interface BookingSummaryListItem {
  visitId: string;
  customerName: string;
  cleaningTypeLabel: string;
  frequencyLabel: string;
  /**
   * The actual booked total (calculated_total) for one-time/agreed bookings.
   * Null for recurring/prepaid — those use listPriceDisplay instead.
   */
  bookedTotal: number | null;
  /** Original quoted range lower bound (for display when bookedTotal unavailable) */
  quotedRangeLower: number | null;
  quotedRangeUpper: number | null;
  serviceCity: string | null;
  serviceState: string | null;
  serviceZip: string | null;
  bedrooms: number | null;
  fullBathrooms: number | null;
  squareFeet: number | null;
  visitNumber: number | null;
  movePackageLevel: "basic" | "complete" | null;
  /** Booking type classification */
  bookingTypeKind: BookingTypeKind;
  /** Is this an agreed quote? */
  isAgreedQuote: boolean;
  /** Is this a prepaid package visit? */
  isPrepaidPackage: boolean;
  /** Is this a recurring visit? */
  isRecurring: boolean;
  /** Context-specific admin list price wording (Batch 2). */
  listPriceDisplay: AdminListPriceDisplay;
}

/**
 * Batch-fetches booking summary data for multiple visits.
 * Optimized to avoid N+1 queries — bookings, customers, and visit pricing
 * are each fetched in a single query.
 */
export async function batchResolveBookingSummaryForVisits(
  visits: Array<{
    id: string;
    customerId: string;
    bookingOrderId: string | null;
    cleaningType: string | null;
    frequency: string | null;
    visitNumber: number | null;
    serviceCity: string | null;
    serviceState: string | null;
    serviceZip: string | null;
    prepaidPackageId?: string | null;
    recurringScheduleId?: string | null;
  }>
): Promise<Map<string, BookingSummaryListItem>> {
  const result = new Map<string, BookingSummaryListItem>();
  if (visits.length === 0) return result;

  const supabase = createSupabaseAdminClient();

  // Collect all booking order IDs
  const bookingOrderIds = visits.map((v) => v.bookingOrderId).filter((id): id is string => id != null);

  // Fetch all booking orders in one query
  const bookingOrdersMap = new Map<
    string,
    {
      calculated_total: number | null;
      display_range_lower: number | null;
      display_range_upper: number | null;
      booking_type: string | null;
      frequency: string | null;
      pricing_snapshot: PricingSnapshotRow | null;
    }
  >();

  if (bookingOrderIds.length > 0) {
    const { data: bookingOrders, error } = await supabase
      .from("booking_orders")
      .select("id,calculated_total,display_range_lower,display_range_upper,booking_type,frequency,pricing_snapshot")
      .in("id", bookingOrderIds);

    if (error) {
      throw new Error(`[booking-summary] batch booking_orders lookup failed: ${error.message}`);
    }

    for (const order of bookingOrders ?? []) {
      bookingOrdersMap.set(order.id, {
        calculated_total: order.calculated_total != null ? Number(order.calculated_total) : null,
        display_range_lower: order.display_range_lower != null ? Number(order.display_range_lower) : null,
        display_range_upper: order.display_range_upper != null ? Number(order.display_range_upper) : null,
        booking_type: order.booking_type as string | null,
        frequency: order.frequency as string | null,
        pricing_snapshot: order.pricing_snapshot as PricingSnapshotRow | null,
      });
    }
  }

  // Batch-fetch service_visit_pricing so one-time visits without a booking
  // still surface a confirmed price on the Requests list (no N+1).
  const visitIds = visits.map((v) => v.id);
  const visitPricingMap = new Map<
    string,
    { priceStatus: string; totalAmount: number; amountDueFromCustomer: number; paymentStatus: string }
  >();
  if (visitIds.length > 0) {
    const { data: pricingRows, error: pricingError } = await supabase
      .from("service_visit_pricing")
      .select("service_visit_id,price_status,total_amount,amount_due_from_customer,payment_status")
      .in("service_visit_id", visitIds);
    if (pricingError) {
      throw new Error(`[booking-summary] batch service_visit_pricing lookup failed: ${pricingError.message}`);
    }
    for (const row of pricingRows ?? []) {
      visitPricingMap.set(row.service_visit_id as string, {
        priceStatus: row.price_status as string,
        totalAmount: Number(row.total_amount),
        amountDueFromCustomer: Number(row.amount_due_from_customer),
        paymentStatus: row.payment_status as string,
      });
    }
  }

  // Batch-fetch active recurring scope approved bases + schedule cadences
  // (one query each — no N+1). Cadence fills in when visit frequency is missing.
  const recurringScheduleIds = [
    ...new Set(visits.map((v) => v.recurringScheduleId).filter((id): id is string => id != null && id !== "")),
  ];
  const recurringBaseBySchedule = new Map<string, number>();
  const cadenceBySchedule = new Map<string, string>();
  if (recurringScheduleIds.length > 0) {
    const [scopeResult, cadenceResult] = await Promise.all([
      supabase
        .from("recurring_scope_versions")
        .select("recurring_schedule_id,approved_base_amount")
        .in("recurring_schedule_id", recurringScheduleIds)
        .eq("status", "active"),
      supabase.from("recurring_schedules").select("id,cadence").in("id", recurringScheduleIds),
    ]);
    if (scopeResult.error) {
      throw new Error(
        `[booking-summary] batch recurring_scope_versions lookup failed: ${scopeResult.error.message}`
      );
    }
    if (cadenceResult.error) {
      throw new Error(
        `[booking-summary] batch recurring_schedules lookup failed: ${cadenceResult.error.message}`
      );
    }
    for (const row of scopeResult.data ?? []) {
      if (row.approved_base_amount != null) {
        recurringBaseBySchedule.set(row.recurring_schedule_id as string, Number(row.approved_base_amount));
      }
    }
    for (const row of cadenceResult.data ?? []) {
      if (row.cadence != null) {
        cadenceBySchedule.set(row.id as string, row.cadence as string);
      }
    }
  }

  // Batch-fetch prepaid package payment verification (never label cancelled /
  // unpaid packages as covered without evidence).
  const prepaidPackageIds = [
    ...new Set(visits.map((v) => v.prepaidPackageId).filter((id): id is string => id != null && id !== "")),
  ];
  const packagePaidVerifiedById = new Map<string, boolean>();
  if (prepaidPackageIds.length > 0) {
    const { data: packageRows, error: packageError } = await supabase
      .from("prepaid_packages")
      .select("id,status,package_total_paid")
      .in("id", prepaidPackageIds);
    if (packageError) {
      throw new Error(`[booking-summary] batch prepaid_packages lookup failed: ${packageError.message}`);
    }
    for (const row of packageRows ?? []) {
      const paid =
        row.package_total_paid != null && Number.isFinite(Number(row.package_total_paid))
          ? Number(row.package_total_paid)
          : null;
      packagePaidVerifiedById.set(
        row.id as string,
        paid != null && paid > 0 && row.status !== "cancelled"
      );
    }
  }

  // Collect all customer IDs
  const customerIds = [...new Set(visits.map((v) => v.customerId))];

  // Fetch all customer names in one query
  const customerNameMap = new Map<string, string>();
  if (customerIds.length > 0) {
    const { data: customers, error } = await supabase.from("customers").select("id,name").in("id", customerIds);

    if (error) {
      throw new Error(`[booking-summary] batch customers lookup failed: ${error.message}`);
    }

    for (const customer of customers ?? []) {
      customerNameMap.set(customer.id, customer.name);
    }
  }

  // Build results
  for (const visit of visits) {
    const booking = visit.bookingOrderId != null ? bookingOrdersMap.get(visit.bookingOrderId) : null;

    const snapshot = booking?.pricing_snapshot ?? null;
    const snapshotInput = snapshot?.input;
    const snapshotResult = snapshot?.result;

    // Classify the booking type
    const isAgreedQuote = isAgreedQuoteSnapshot(snapshot);
    const rawFrequency = booking?.frequency ?? visit.frequency ?? snapshotInput?.frequency ?? null;

    const bookingTypeKind = classifyBookingType({
      bookingType: booking?.booking_type ?? null,
      frequency: rawFrequency,
      prepaidPackageId: visit.prepaidPackageId ?? null,
      recurringScheduleId: visit.recurringScheduleId ?? null,
      isAgreedQuote,
    });

    const isPrepaidPackage = bookingTypeKind === "prepaid_package";
    const isRecurring = bookingTypeKind === "recurring";

    const scheduleCadence =
      visit.recurringScheduleId != null ? (cadenceBySchedule.get(visit.recurringScheduleId) ?? null) : null;
    const frequency = isRecurring
      ? resolveRecurringFrequencyDisplay(rawFrequency, scheduleCadence)
      : rawFrequency;

    let bookedTotal: number | null = null;
    if (booking != null && !isPrepaidPackage && !isRecurring) {
      bookedTotal = booking.calculated_total;
    }

    const bedrooms = snapshotInput?.rooms?.bedrooms ?? null;
    const fullBathrooms = snapshotInput?.rooms?.fullBathrooms ?? null;
    const squareFeet = snapshotInput?.squareFeet ?? null;

    const cleaningType = visit.cleaningType ?? snapshotInput?.cleaningType ?? null;
    const movePackageLevel: MovePackageLevel | null =
      cleaningType === "move" ? (snapshotInput?.movePackageLevel ?? snapshotResult?.movePackageLevel ?? "basic") : null;
    const moveDirection: MoveDirection | null =
      cleaningType === "move" ? (snapshotInput?.moveDirection ?? snapshotResult?.moveDirection ?? null) : null;

    const quotedRangeLower = booking?.display_range_lower ?? snapshotResult?.range?.lower ?? null;
    const quotedRangeUpper = booking?.display_range_upper ?? snapshotResult?.range?.upper ?? null;
    const visitPricing = visitPricingMap.get(visit.id) ?? null;
    const recurringApprovedBaseAmount =
      visit.recurringScheduleId != null ? (recurringBaseBySchedule.get(visit.recurringScheduleId) ?? null) : null;
    const packagePaidVerified =
      visit.prepaidPackageId != null
        ? (packagePaidVerifiedById.get(visit.prepaidPackageId) ?? false)
        : false;

    const listPriceDisplay = resolveAdminListPriceDisplay({
      isPrepaidPackage,
      isRecurring,
      packagePaidVerified,
      bookedTotal,
      quotedRangeLower,
      quotedRangeUpper,
      visitPricing,
      recurringApprovedBaseAmount,
    });

    result.set(visit.id, {
      visitId: visit.id,
      customerName: customerNameMap.get(visit.customerId) ?? "Unknown customer",
      cleaningTypeLabel: formatCleaningServiceLabel({
        cleaningType,
        moveDirection,
        movePackageLevel,
        includeCompleteNote: false,
      }),
      frequencyLabel: getFrequencyLabel(frequency),
      bookedTotal,
      quotedRangeLower,
      quotedRangeUpper,
      serviceCity: visit.serviceCity,
      serviceState: visit.serviceState,
      serviceZip: visit.serviceZip ?? snapshotInput?.zip ?? null,
      bedrooms,
      fullBathrooms,
      squareFeet,
      visitNumber: visit.visitNumber,
      movePackageLevel,
      bookingTypeKind,
      isAgreedQuote,
      isPrepaidPackage,
      isRecurring,
      listPriceDisplay,
    });
  }

  return result;
}
