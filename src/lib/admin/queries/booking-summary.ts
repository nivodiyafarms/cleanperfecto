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
  /** For prepaid visits - used only for classification, not financial display */
  prepaidPackageId: string | null;
  /** For recurring visits - used only for classification, not financial display */
  recurringScheduleId: string | null;
  /** Visit-level data for fallback display */
  cleaningType: string | null;
  frequency: string | null;
  serviceAddressLine1: string | null;
  serviceAddressLine2: string | null;
  serviceCity: string | null;
  serviceState: string | null;
  serviceZip: string | null;
}

/**
 * Final Scope baseline display for one-time / agreed-quote visits when no
 * service_visit_pricing row exists yet. Prepaid and recurring never use this
 * path — they keep production "No estimate yet" until visit pricing exists.
 */
export type FinalScopeBaselineDisplay =
  | { kind: "one_time_baseline"; bookedTotal: number; additionalCharges: number; adjustments: number; totalToSend: number }
  | { kind: "no_estimate" };

export function resolveFinalScopeBaselineDisplay(input: {
  bookedTotal: number | null;
  hasVisitPricing: boolean;
  isPrepaidPackage: boolean;
  isRecurring: boolean;
}): FinalScopeBaselineDisplay {
  if (input.hasVisitPricing) {
    // Visit pricing is rendered separately by the page — not this helper.
    return { kind: "no_estimate" };
  }
  if (input.isPrepaidPackage || input.isRecurring) {
    return { kind: "no_estimate" };
  }
  if (input.bookedTotal != null) {
    return {
      kind: "one_time_baseline",
      bookedTotal: input.bookedTotal,
      additionalCharges: 0,
      adjustments: 0,
      totalToSend: input.bookedTotal,
    };
  }
  return { kind: "no_estimate" };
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
 * PR #36 SCOPE (narrowed):
 * - One-time bookings: Full financial display with bookedTotal
 * - Agreed-quote bookings: Full financial display with bookedTotal
 * - Recurring/prepaid: Customer/property info only, NO new financial amounts
 *
 * For recurring and prepaid visits, this function returns null for bookedTotal
 * to preserve existing production finalization behavior. A separate PR will
 * handle verified recurring/prepaid financial displays.
 */
export async function resolveBookingSummaryForVisit(
  input: ResolveBookingSummaryInput
): Promise<BookingSummaryData | null> {
  const supabase = createSupabaseAdminClient();
  const bookingRepo = createSupabaseBookingRepository();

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

  let bookingOrder: BookingOrderRow | null = null;
  let quoteSnapshot: PricingSnapshotRow | null = null;
  let customerMessage: string | null = null;
  let leadSource: string | null = null;
  let leadSourceDetail: string | null = null;
  let quoteZip: string | null = null;
  let quoteAttribution: AttributionRecord | null = null;

  // Fetch booking order if available
  if (input.bookingOrderId != null) {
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

  // Determine the booked total - PR #36 SCOPE: Only for verified one-time and agreed-quote
  // For recurring/prepaid, return null to preserve existing production behavior
  let bookedTotal: number | null = null;
  if (bookingOrder != null && !isPrepaidPackage && !isRecurring) {
    // One-time or agreed quote: use the saved calculated_total
    bookedTotal = bookingOrder.calculatedTotal;
  }

  // Internal calculated estimate (before customer-facing range was applied)
  const internalCalculatedEstimate = snapshotResult?.calculatedTotal ?? null;

  // Cleaning type - use visit data as fallback
  const cleaningType = bookingOrder?.cleaningType ?? input.cleaningType ?? snapshotInput?.cleaningType ?? null;
  const movePackageLevel: MovePackageLevel | null =
    cleaningType === "move" ? (snapshotInput?.movePackageLevel ?? snapshotResult?.movePackageLevel ?? "basic") : null;
  const moveDirection: MoveDirection | null =
    cleaningType === "move" ? (snapshotInput?.moveDirection ?? snapshotResult?.moveDirection ?? null) : null;

  // Half bathrooms - explicitly include 0 as a valid value
  const halfBathrooms = snapshotInput?.rooms?.halfBathrooms ?? null;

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
    frequencyLabel: getFrequencyLabel(frequency),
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

    quotedRangeLower: bookingOrder?.displayRangeLower ?? snapshotResult?.range?.lower ?? null,
    quotedRangeUpper: bookingOrder?.displayRangeUpper ?? snapshotResult?.range?.upper ?? null,
    bookedTotal,
    firstCleaningDiscount:
      snapshotResult?.discountProgram === "first_cleaning" && typeof snapshotResult?.firstCleaningDiscount === "number"
        ? snapshotResult.firstCleaningDiscount
        : null,
    firstCleaningDiscountPercent:
      snapshotResult?.discountProgram === "first_cleaning" && typeof snapshotResult?.activeFirstCleaningOfferPercent === "number"
        ? snapshotResult.activeFirstCleaningOfferPercent
        : null,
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
   * PR #36 scope: null for recurring/prepaid to preserve existing behavior.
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
}

/**
 * Batch-fetches booking summary data for multiple visits.
 * Optimized to avoid N+1 queries - fetches all bookings in batch.
 *
 * PR #36 SCOPE (narrowed):
 * - One-time bookings: bookedTotal from calculated_total
 * - Agreed-quote bookings: bookedTotal from calculated_total
 * - Recurring/prepaid: bookedTotal is null (preserve existing behavior)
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
    const frequency = booking?.frequency ?? visit.frequency ?? snapshotInput?.frequency ?? null;

    const bookingTypeKind = classifyBookingType({
      bookingType: booking?.booking_type ?? null,
      frequency,
      prepaidPackageId: visit.prepaidPackageId ?? null,
      recurringScheduleId: visit.recurringScheduleId ?? null,
      isAgreedQuote,
    });

    const isPrepaidPackage = bookingTypeKind === "prepaid_package";
    const isRecurring = bookingTypeKind === "recurring";

    // Determine booked total - PR #36 scope: only for verified one-time and agreed-quote
    let bookedTotal: number | null = null;
    if (booking != null && !isPrepaidPackage && !isRecurring) {
      bookedTotal = booking.calculated_total;
    }

    // Extract property details from pricing snapshot if available
    const bedrooms = snapshotInput?.rooms?.bedrooms ?? null;
    const fullBathrooms = snapshotInput?.rooms?.fullBathrooms ?? null;
    const squareFeet = snapshotInput?.squareFeet ?? null;

    // Determine move package level / direction for the service label
    const cleaningType = visit.cleaningType ?? snapshotInput?.cleaningType ?? null;
    const movePackageLevel: MovePackageLevel | null =
      cleaningType === "move" ? (snapshotInput?.movePackageLevel ?? snapshotResult?.movePackageLevel ?? "basic") : null;
    const moveDirection: MoveDirection | null =
      cleaningType === "move" ? (snapshotInput?.moveDirection ?? snapshotResult?.moveDirection ?? null) : null;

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
      quotedRangeLower: booking?.display_range_lower ?? snapshotResult?.range?.lower ?? null,
      quotedRangeUpper: booking?.display_range_upper ?? snapshotResult?.range?.upper ?? null,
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
    });
  }

  return result;
}
