import "server-only";

import type { BookingOrderRow } from "@/lib/booking/types";
import { createSupabaseBookingRepository } from "@/lib/booking/supabase-booking-repository";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { PricingSnapshotRow } from "./quotes";
import { extrasLinesFromSnapshot, type ExtraLine } from "@/lib/quote/extras-lines";
import { SERVICES } from "@/lib/services";

/**
 * Cleaning-type display label: returns the proper service name from SERVICES
 * (e.g. "Move-In/Move-Out Cleaning") rather than raw enum values ("move").
 */
export function getCleaningTypeLabel(cleaningType: string | null): string {
  if (!cleaningType) return "—";
  const service = SERVICES.find((s) => s.id === cleaningType);
  return service?.name ?? cleaningType;
}

/**
 * Booking type classification for display purposes.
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

  /** Cleaning type label (e.g. "Move-In/Move-Out Cleaning") */
  cleaningTypeLabel: string;
  /** Frequency label (e.g. "One-time", "Weekly") */
  frequencyLabel: string;
  /** Move package level if applicable */
  movePackageLevel: "basic" | "complete" | null;

  /** Property type label */
  propertyTypeLabel: string;
  /** Bedroom count */
  bedrooms: number | null;
  /** Full bathroom count */
  fullBathrooms: number | null;
  /** Half bathroom count */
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
  /** Booked total (from booking_orders.calculated_total — the actual amount for finalization) */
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
  /** Whether booked extras differ from originally quoted extras */
  extrasChanged: boolean;

  /** Is this a prepaid package? */
  isPrepaidPackage: boolean;
  /** Is this a recurring booking (not prepaid)? */
  isRecurring: boolean;
  /** Is this an agreed quote booking? */
  isAgreedQuote: boolean;
  /** Booking type classification */
  bookingTypeKind: BookingTypeKind;
  /** Number of visits in package */
  visitCount: number | null;
  /** Prepaid package total */
  prepaidPackageTotal: number | null;
  /** Effective per-visit price */
  effectivePricePerVisit: number | null;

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
  // Agreed quotes have agreedQuote metadata in their snapshot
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
 * Resolves full BookingSummaryData for a service visit.
 * Uses booking_orders and quote_requests to build the summary.
 *
 * PRICING ACCURACY: Uses the same saved pricing sources as finalization:
 * - One-time: booking_orders.calculated_total (frozen at booking time)
 * - Agreed quote: The negotiated price from the booking snapshot
 * - Recurring: Would use recurring_scope_versions.approved_base_amount (not shown here, requires visit pricing)
 * - Prepaid: Per-visit coverage from booking + any additional amount due from visit pricing
 *
 * Never recalculates using today's pricing catalog.
 */
export async function resolveBookingSummaryForVisit(
  visitId: string,
  customerId: string,
  bookingOrderId: string | null,
  quoteRequestId: string | null,
  visitNumber: number | null
): Promise<BookingSummaryData | null> {
  const supabase = createSupabaseAdminClient();
  const bookingRepo = createSupabaseBookingRepository();

  // Fetch customer info
  const { data: customer, error: customerError } = await supabase
    .from("customers")
    .select("id,name,email,phone")
    .eq("id", customerId)
    .maybeSingle();

  if (customerError) {
    throw new Error(`[booking-summary] customer lookup failed: ${customerError.message}`);
  }

  let bookingOrder: BookingOrderRow | null = null;
  let quoteSnapshot: PricingSnapshotRow | null = null;
  let customerMessage: string | null = null;
  let quoteZip: string | null = null;

  // Fetch booking order if available
  if (bookingOrderId) {
    bookingOrder = await bookingRepo.findBookingOrderById(bookingOrderId);
  }

  // Fetch quote request for additional details (message, original quote, ZIP)
  const quoteId = quoteRequestId ?? bookingOrder?.quoteRequestId ?? null;
  if (quoteId) {
    const { data: quote, error: quoteError } = await supabase
      .from("quote_requests")
      .select("id,message,pricing_snapshot,display_range_lower,display_range_upper,calculated_total,prepaid_package_total,zip")
      .eq("id", quoteId)
      .maybeSingle();

    if (quoteError) {
      throw new Error(`[booking-summary] quote_requests lookup failed: ${quoteError.message}`);
    }

    if (quote) {
      customerMessage = quote.message;
      quoteSnapshot = quote.pricing_snapshot as PricingSnapshotRow | null;
      quoteZip = quote.zip as string | null;
    }
  }

  if (!bookingOrder && !quoteSnapshot) {
    // No booking or quote data available
    return null;
  }

  // Use booking snapshot as primary source (what was actually booked)
  const bookingSnapshot = bookingOrder?.pricingSnapshot ?? null;
  const snapshot = bookingSnapshot ?? quoteSnapshot;
  const input = snapshot?.input;
  const result = snapshot?.result;

  // Extract extras from booking snapshot (what was booked) and original quote (for comparison)
  const bookedExtras = extrasLinesFromSnapshot(bookingSnapshot);
  const originalQuotedExtras = quoteSnapshot ? extrasLinesFromSnapshot(quoteSnapshot) : [];
  const extrasChanged = quoteSnapshot !== null && bookingSnapshot !== null &&
    extrasSignature(bookedExtras) !== extrasSignature(originalQuotedExtras);

  // Determine booking type
  const isPrepaidPackage = bookingOrder?.bookingType === "prepaid_package";
  const frequency = bookingOrder?.frequency ?? input?.frequency ?? null;
  const isRecurring = !isPrepaidPackage && frequency !== null && frequency !== "one_time";
  const isAgreedQuote = isAgreedQuoteSnapshot(bookingSnapshot) || isAgreedQuoteSnapshot(quoteSnapshot);

  let bookingTypeKind: BookingTypeKind = "unknown";
  if (isPrepaidPackage) {
    bookingTypeKind = "prepaid_package";
  } else if (isAgreedQuote) {
    bookingTypeKind = "agreed_quote";
  } else if (isRecurring) {
    bookingTypeKind = "recurring";
  } else if (bookingOrder) {
    bookingTypeKind = "one_time";
  }

  // Get ZIP from booking snapshot input, booking address, or quote
  const serviceZip = input?.zip ?? quoteZip ?? null;

  // Build address string with ZIP
  const addressParts = [
    bookingOrder?.serviceAddressLine1,
    bookingOrder?.serviceAddressLine2,
    bookingOrder?.serviceCity,
    bookingOrder?.serviceState,
    serviceZip,
  ].filter(Boolean);

  // For one-time bookings, bookedTotal is calculated_total (the finalization baseline).
  // For prepaid packages, we show the per-visit effective price, not the package total.
  // Never use quoteDisplayAmount which could return prepaid_package_total — that's for
  // the package listing, not individual visit display.
  const bookedTotal = bookingOrder?.calculatedTotal ?? result?.calculatedTotal ?? null;

  // Internal calculated estimate (before customer-facing range was applied)
  const internalCalculatedEstimate = result?.calculatedTotal ?? null;

  return {
    customerName: customer?.name ?? "Unknown customer",
    customerEmail: customer?.email ?? null,
    customerPhone: customer?.phone ?? null,
    quoteRequestId: quoteId,
    customerMessage,

    cleaningTypeLabel: getCleaningTypeLabel(bookingOrder?.cleaningType ?? input?.cleaningType ?? null),
    frequencyLabel: getFrequencyLabel(bookingOrder?.frequency ?? input?.frequency ?? null),
    movePackageLevel:
      input?.cleaningType === "move" ? (input?.movePackageLevel ?? result?.movePackageLevel ?? "basic") : null,

    propertyTypeLabel: getPropertyTypeLabel(input?.propertyKind),
    bedrooms: input?.rooms?.bedrooms ?? null,
    fullBathrooms: input?.rooms?.fullBathrooms ?? null,
    halfBathrooms: input?.rooms?.halfBathrooms ?? null,
    squareFeet: input?.squareFeet ?? null,
    conditionLabel: getConditionLabel(input?.condition),

    serviceAddress: addressParts.length > 0 ? addressParts.join(", ") : null,
    serviceCity: bookingOrder?.serviceCity ?? null,
    serviceState: bookingOrder?.serviceState ?? null,
    serviceZip,

    quotedRangeLower: bookingOrder?.displayRangeLower ?? result?.range?.lower ?? null,
    quotedRangeUpper: bookingOrder?.displayRangeUpper ?? result?.range?.upper ?? null,
    bookedTotal,
    firstCleaningDiscount:
      result?.discountProgram === "first_cleaning" && typeof result?.firstCleaningDiscount === "number"
        ? result.firstCleaningDiscount
        : null,
    firstCleaningDiscountPercent:
      result?.discountProgram === "first_cleaning" && typeof result?.activeFirstCleaningOfferPercent === "number"
        ? result.activeFirstCleaningOfferPercent
        : null,
    discountProgram: result?.discountProgram ?? null,

    moveCompleteUpgrade:
      result?.movePackageLevel === "complete" && typeof result?.moveCompleteUpgrade === "number"
        ? result.moveCompleteUpgrade
        : null,
    bookedExtras,
    originalQuotedExtras,
    extrasChanged,

    isPrepaidPackage,
    isRecurring,
    isAgreedQuote,
    bookingTypeKind,
    visitCount: bookingOrder?.visitCount ?? result?.visitCount ?? null,
    prepaidPackageTotal: bookingOrder?.prepaidPackageTotal ?? result?.prepaidPackageTotal ?? null,
    effectivePricePerVisit: bookingOrder?.effectivePricePerVisit ?? result?.effectivePricePerVisit ?? null,

    visitNumber,

    internalCalculatedEstimate,
  };
}

/** Minimal booking info for list views - avoids N+1 queries */
export interface BookingSummaryListItem {
  visitId: string;
  customerName: string;
  cleaningTypeLabel: string;
  frequencyLabel: string;
  /** The actual booked total (calculated_total) — the finalization baseline */
  bookedTotal: number | null;
  /** Original quoted range upper bound (for display when bookedTotal unavailable) */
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
}

/**
 * Batch-fetches booking summary data for multiple visits.
 * Optimized to avoid N+1 queries - fetches all bookings in one query.
 *
 * PRICING ACCURACY: Uses calculated_total (the actual finalization baseline),
 * never substitutes promotional prices or recalculates with today's catalog.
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
  }>
): Promise<Map<string, BookingSummaryListItem>> {
  const result = new Map<string, BookingSummaryListItem>();
  if (visits.length === 0) return result;

  const supabase = createSupabaseAdminClient();

  // Collect all booking order IDs
  const bookingOrderIds = visits.map((v) => v.bookingOrderId).filter((id): id is string => id !== null);

  // Fetch all booking orders in one query
  const bookingOrdersMap = new Map<
    string,
    {
      calculated_total: number | null;
      display_range_lower: number | null;
      display_range_upper: number | null;
      prepaid_package_total: number | null;
      booking_type: string | null;
      frequency: string | null;
      pricing_snapshot: PricingSnapshotRow | null;
    }
  >();

  if (bookingOrderIds.length > 0) {
    const { data: bookingOrders, error } = await supabase
      .from("booking_orders")
      .select("id,calculated_total,display_range_lower,display_range_upper,prepaid_package_total,booking_type,frequency,pricing_snapshot")
      .in("id", bookingOrderIds);

    if (error) {
      throw new Error(`[booking-summary] batch booking_orders lookup failed: ${error.message}`);
    }

    for (const order of bookingOrders ?? []) {
      bookingOrdersMap.set(order.id, {
        calculated_total: order.calculated_total != null ? Number(order.calculated_total) : null,
        display_range_lower: order.display_range_lower != null ? Number(order.display_range_lower) : null,
        display_range_upper: order.display_range_upper != null ? Number(order.display_range_upper) : null,
        prepaid_package_total: order.prepaid_package_total != null ? Number(order.prepaid_package_total) : null,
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
    const booking = visit.bookingOrderId ? bookingOrdersMap.get(visit.bookingOrderId) : null;
    const snapshot = booking?.pricing_snapshot;
    const input = snapshot?.input;
    const snapshotResult = snapshot?.result;

    // Use calculated_total directly — this is the finalization baseline.
    // Never use quoteDisplayAmount which could return prepaid_package_total.
    const bookedTotal = booking?.calculated_total ?? null;

    // Extract property details from pricing snapshot if available
    const bedrooms = input?.rooms?.bedrooms ?? null;
    const fullBathrooms = input?.rooms?.fullBathrooms ?? null;
    const squareFeet = input?.squareFeet ?? null;

    // Determine move package level
    const movePackageLevel: "basic" | "complete" | null =
      input?.cleaningType === "move" ? (input?.movePackageLevel ?? snapshotResult?.movePackageLevel ?? "basic") : null;

    // Determine booking type
    const isPrepaidPackage = booking?.booking_type === "prepaid_package";
    const frequency = booking?.frequency ?? visit.frequency ?? input?.frequency ?? null;
    const isRecurring = !isPrepaidPackage && frequency !== null && frequency !== "one_time";
    const isAgreedQuote = isAgreedQuoteSnapshot(snapshot ?? null);

    let bookingTypeKind: BookingTypeKind = "unknown";
    if (isPrepaidPackage) {
      bookingTypeKind = "prepaid_package";
    } else if (isAgreedQuote) {
      bookingTypeKind = "agreed_quote";
    } else if (isRecurring) {
      bookingTypeKind = "recurring";
    } else if (booking) {
      bookingTypeKind = "one_time";
    }

    result.set(visit.id, {
      visitId: visit.id,
      customerName: customerNameMap.get(visit.customerId) ?? "Unknown customer",
      cleaningTypeLabel: getCleaningTypeLabel(visit.cleaningType ?? input?.cleaningType ?? null),
      frequencyLabel: getFrequencyLabel(visit.frequency ?? input?.frequency ?? null),
      bookedTotal,
      quotedRangeLower: booking?.display_range_lower ?? snapshotResult?.range?.lower ?? null,
      quotedRangeUpper: booking?.display_range_upper ?? snapshotResult?.range?.upper ?? null,
      serviceCity: visit.serviceCity,
      serviceState: visit.serviceState,
      serviceZip: visit.serviceZip ?? input?.zip ?? null,
      bedrooms,
      fullBathrooms,
      squareFeet,
      visitNumber: visit.visitNumber,
      movePackageLevel,
      bookingTypeKind,
      isAgreedQuote,
    });
  }

  return result;
}
