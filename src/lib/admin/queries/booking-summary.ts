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
  /** Prepaid package total */
  prepaidPackageTotal: number | null;
  /** Effective per-visit price (the prepaid coverage per visit) */
  effectivePricePerVisit: number | null;

  /** Visit number within package or recurring schedule */
  visitNumber: number | null;

  /** Internal calculated estimate (from pricing engine, before rounding to customer-facing range) */
  internalCalculatedEstimate: number | null;

  /** For recurring visits: the approved base amount from recurring_scope_versions */
  recurringApprovedBaseAmount: number | null;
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
 * Input for resolving booking summary - all available visit data
 */
export interface ResolveBookingSummaryInput {
  visitId: string;
  customerId: string;
  bookingOrderId: string | null;
  quoteRequestId: string | null;
  visitNumber: number | null;
  /** For prepaid visits */
  prepaidPackageId: string | null;
  /** For recurring visits */
  recurringScheduleId: string | null;
  /** Visit-level data for fallback */
  cleaningType: string | null;
  frequency: string | null;
  serviceAddressLine1: string | null;
  serviceAddressLine2: string | null;
  serviceCity: string | null;
  serviceState: string | null;
  serviceZip: string | null;
}

/**
 * Resolves full BookingSummaryData for a service visit.
 * Uses booking_orders, quote_requests, prepaid_packages, and recurring_scope_versions
 * to build the summary.
 *
 * PRICING ACCURACY: Uses the same saved pricing sources as finalization:
 * - One-time: booking_orders.calculated_total (frozen at booking time)
 * - Agreed quote: The negotiated price from the booking snapshot
 * - Recurring: recurring_scope_versions.approved_base_amount
 * - Prepaid: prepaid_packages.effective_price_per_visit
 *
 * Never recalculates using today's pricing catalog.
 *
 * IMPORTANT: This function ALWAYS returns data when customer info is available,
 * even if booking/quote references are missing. It falls back to visit-level
 * data for display.
 */
export async function resolveBookingSummaryForVisit(
  visitId: string,
  customerId: string,
  bookingOrderId: string | null,
  quoteRequestId: string | null,
  visitNumber: number | null,
  prepaidPackageId?: string | null,
  recurringScheduleId?: string | null,
  visitData?: {
    cleaningType: string | null;
    frequency: string | null;
    serviceAddressLine1: string | null;
    serviceAddressLine2: string | null;
    serviceCity: string | null;
    serviceState: string | null;
    serviceZip: string | null;
  }
): Promise<BookingSummaryData | null> {
  const supabase = createSupabaseAdminClient();
  const bookingRepo = createSupabaseBookingRepository();

  // Fetch customer info - always needed
  const { data: customer, error: customerError } = await supabase
    .from("customers")
    .select("id,name,email,phone")
    .eq("id", customerId)
    .maybeSingle();

  if (customerError) {
    throw new Error(`[booking-summary] customer lookup failed: ${customerError.message}`);
  }

  // If no customer found, we can't display anything meaningful
  if (!customer) {
    return null;
  }

  let bookingOrder: BookingOrderRow | null = null;
  let quoteSnapshot: PricingSnapshotRow | null = null;
  let customerMessage: string | null = null;
  let quoteZip: string | null = null;
  let prepaidPackageData: {
    effectivePricePerVisit: number;
    bookingOrderId: string;
    packageTotalPaid?: number;
  } | null = null;
  let recurringApprovedBaseAmount: number | null = null;

  // Fetch booking order if available
  if (bookingOrderId) {
    bookingOrder = await bookingRepo.findBookingOrderById(bookingOrderId);
  }

  // For prepaid visits without direct booking order, resolve through prepaid package
  if (!bookingOrder && prepaidPackageId) {
    const { data: pkg, error: pkgError } = await supabase
      .from("prepaid_packages")
      .select("id,booking_order_id,effective_price_per_visit,package_total_paid")
      .eq("id", prepaidPackageId)
      .maybeSingle();

    if (pkgError) {
      throw new Error(`[booking-summary] prepaid_packages lookup failed: ${pkgError.message}`);
    }

    if (pkg) {
      prepaidPackageData = {
        effectivePricePerVisit: Number(pkg.effective_price_per_visit),
        bookingOrderId: pkg.booking_order_id,
        packageTotalPaid: pkg.package_total_paid != null ? Number(pkg.package_total_paid) : undefined,
      };

      // Fetch the package's booking order for scope details
      if (pkg.booking_order_id) {
        bookingOrder = await bookingRepo.findBookingOrderById(pkg.booking_order_id);
      }
    }
  }

  // For recurring visits without direct booking order, resolve through recurring_scope_versions
  if (!bookingOrder && recurringScheduleId) {
    const { data: scopeVersion, error: scopeError } = await supabase
      .from("recurring_scope_versions")
      .select("id,approved_base_amount,pricing_snapshot,recurring_schedule_id")
      .eq("recurring_schedule_id", recurringScheduleId)
      .eq("status", "active")
      .maybeSingle();

    if (scopeError) {
      throw new Error(`[booking-summary] recurring_scope_versions lookup failed: ${scopeError.message}`);
    }

    if (scopeVersion && scopeVersion.approved_base_amount !== null) {
      recurringApprovedBaseAmount = Number(scopeVersion.approved_base_amount);
      // The pricing_snapshot from scope version can provide property details
      if (scopeVersion.pricing_snapshot && !quoteSnapshot) {
        quoteSnapshot = scopeVersion.pricing_snapshot as PricingSnapshotRow;
      }
    }

    // Also try to get the recurring schedule's booking order for more context
    const { data: schedule, error: schedError } = await supabase
      .from("recurring_schedules")
      .select("id,booking_order_id")
      .eq("id", recurringScheduleId)
      .maybeSingle();

    if (!schedError && schedule?.booking_order_id && !bookingOrder) {
      bookingOrder = await bookingRepo.findBookingOrderById(schedule.booking_order_id);
    }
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
      if (!quoteSnapshot) {
        quoteSnapshot = quote.pricing_snapshot as PricingSnapshotRow | null;
      }
      quoteZip = quote.zip as string | null;
    }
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

  // Determine if this is a prepaid visit (either from bookingOrder or prepaidPackageId)
  const isPrepaidPackage = bookingOrder?.bookingType === "prepaid_package" || prepaidPackageId !== null;
  const frequency = bookingOrder?.frequency ?? visitData?.frequency ?? input?.frequency ?? null;
  const isRecurring = !isPrepaidPackage && (recurringScheduleId !== null || (frequency !== null && frequency !== "one_time"));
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

  // Get ZIP from booking snapshot input, booking address, visit data, or quote
  const serviceZip = input?.zip ?? visitData?.serviceZip ?? quoteZip ?? null;

  // Build address string with ZIP - use visit data as fallback
  const addressParts = [
    bookingOrder?.serviceAddressLine1 ?? visitData?.serviceAddressLine1,
    bookingOrder?.serviceAddressLine2 ?? visitData?.serviceAddressLine2,
    bookingOrder?.serviceCity ?? visitData?.serviceCity,
    bookingOrder?.serviceState ?? visitData?.serviceState,
    serviceZip,
  ].filter(Boolean);

  // Determine the booked total based on booking type
  let bookedTotal: number | null = null;
  if (bookingOrder) {
    // For one-time and agreed quotes, use calculated_total
    bookedTotal = bookingOrder.calculatedTotal;
  } else if (prepaidPackageData) {
    // For prepaid visits, the "booked" amount is the per-visit coverage
    bookedTotal = prepaidPackageData.effectivePricePerVisit;
  } else if (recurringApprovedBaseAmount !== null) {
    // For recurring visits, use the approved base amount
    bookedTotal = recurringApprovedBaseAmount;
  } else if (result?.calculatedTotal !== null && result?.calculatedTotal !== undefined) {
    bookedTotal = result.calculatedTotal;
  }

  // Internal calculated estimate (before customer-facing range was applied)
  const internalCalculatedEstimate = result?.calculatedTotal ?? null;

  // Cleaning type and frequency - use visit data as fallback
  const cleaningType = bookingOrder?.cleaningType ?? visitData?.cleaningType ?? input?.cleaningType ?? null;

  return {
    customerName: customer.name ?? "Unknown customer",
    customerEmail: customer.email ?? null,
    customerPhone: customer.phone ?? null,
    quoteRequestId: quoteId,
    customerMessage,

    cleaningTypeLabel: getCleaningTypeLabel(cleaningType),
    frequencyLabel: getFrequencyLabel(frequency),
    movePackageLevel:
      cleaningType === "move" ? (input?.movePackageLevel ?? result?.movePackageLevel ?? "basic") : null,

    propertyTypeLabel: getPropertyTypeLabel(input?.propertyKind),
    bedrooms: input?.rooms?.bedrooms ?? null,
    fullBathrooms: input?.rooms?.fullBathrooms ?? null,
    halfBathrooms: input?.rooms?.halfBathrooms ?? null,
    squareFeet: input?.squareFeet ?? null,
    conditionLabel: getConditionLabel(input?.condition),

    serviceAddress: addressParts.length > 0 ? addressParts.join(", ") : null,
    serviceCity: bookingOrder?.serviceCity ?? visitData?.serviceCity ?? null,
    serviceState: bookingOrder?.serviceState ?? visitData?.serviceState ?? null,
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
    prepaidPackageTotal: bookingOrder?.prepaidPackageTotal ?? prepaidPackageData?.packageTotalPaid ?? result?.prepaidPackageTotal ?? null,
    effectivePricePerVisit: bookingOrder?.effectivePricePerVisit ?? prepaidPackageData?.effectivePricePerVisit ?? result?.effectivePricePerVisit ?? null,

    visitNumber,

    internalCalculatedEstimate,
    recurringApprovedBaseAmount,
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
  /** Is this a prepaid package visit? */
  isPrepaidPackage: boolean;
  /** Is this a recurring visit? */
  isRecurring: boolean;
  /** Prepaid per-visit coverage */
  effectivePricePerVisit: number | null;
  /** Recurring approved base amount */
  recurringApprovedBaseAmount: number | null;
}

/**
 * Batch-fetches booking summary data for multiple visits.
 * Optimized to avoid N+1 queries - fetches all bookings, prepaid packages,
 * and recurring scope versions in batch queries.
 *
 * PRICING ACCURACY: Uses calculated_total (the actual finalization baseline),
 * never substitutes promotional prices or recalculates with today's catalog.
 * For prepaid visits, uses effective_price_per_visit.
 * For recurring visits, uses approved_base_amount from recurring_scope_versions.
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
  const bookingOrderIds = visits.map((v) => v.bookingOrderId).filter((id): id is string => id !== null);

  // Fetch all booking orders in one query
  const bookingOrdersMap = new Map<
    string,
    {
      calculated_total: number | null;
      display_range_lower: number | null;
      display_range_upper: number | null;
      prepaid_package_total: number | null;
      effective_price_per_visit: number | null;
      booking_type: string | null;
      frequency: string | null;
      pricing_snapshot: PricingSnapshotRow | null;
    }
  >();

  if (bookingOrderIds.length > 0) {
    const { data: bookingOrders, error } = await supabase
      .from("booking_orders")
      .select("id,calculated_total,display_range_lower,display_range_upper,prepaid_package_total,effective_price_per_visit,booking_type,frequency,pricing_snapshot")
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
        effective_price_per_visit: order.effective_price_per_visit != null ? Number(order.effective_price_per_visit) : null,
        booking_type: order.booking_type as string | null,
        frequency: order.frequency as string | null,
        pricing_snapshot: order.pricing_snapshot as PricingSnapshotRow | null,
      });
    }
  }

  // Collect all prepaid package IDs for visits without booking orders
  const prepaidPackageIds = visits
    .filter((v) => !v.bookingOrderId && v.prepaidPackageId)
    .map((v) => v.prepaidPackageId)
    .filter((id): id is string => id !== null);

  // Fetch all prepaid packages in one query
  const prepaidPackagesMap = new Map<string, { effective_price_per_visit: number; booking_order_id: string }>();
  if (prepaidPackageIds.length > 0) {
    const { data: packages, error } = await supabase
      .from("prepaid_packages")
      .select("id,effective_price_per_visit,booking_order_id")
      .in("id", prepaidPackageIds);

    if (error) {
      throw new Error(`[booking-summary] batch prepaid_packages lookup failed: ${error.message}`);
    }

    for (const pkg of packages ?? []) {
      prepaidPackagesMap.set(pkg.id, {
        effective_price_per_visit: Number(pkg.effective_price_per_visit),
        booking_order_id: pkg.booking_order_id,
      });
    }

    // Also fetch booking orders for prepaid packages
    const pkgBookingOrderIds = [...prepaidPackagesMap.values()]
      .map((p) => p.booking_order_id)
      .filter((id) => !bookingOrdersMap.has(id));

    if (pkgBookingOrderIds.length > 0) {
      const { data: pkgOrders, error: pkgOrderError } = await supabase
        .from("booking_orders")
        .select("id,calculated_total,display_range_lower,display_range_upper,prepaid_package_total,effective_price_per_visit,booking_type,frequency,pricing_snapshot")
        .in("id", pkgBookingOrderIds);

      if (!pkgOrderError) {
        for (const order of pkgOrders ?? []) {
          bookingOrdersMap.set(order.id, {
            calculated_total: order.calculated_total != null ? Number(order.calculated_total) : null,
            display_range_lower: order.display_range_lower != null ? Number(order.display_range_lower) : null,
            display_range_upper: order.display_range_upper != null ? Number(order.display_range_upper) : null,
            prepaid_package_total: order.prepaid_package_total != null ? Number(order.prepaid_package_total) : null,
            effective_price_per_visit: order.effective_price_per_visit != null ? Number(order.effective_price_per_visit) : null,
            booking_type: order.booking_type as string | null,
            frequency: order.frequency as string | null,
            pricing_snapshot: order.pricing_snapshot as PricingSnapshotRow | null,
          });
        }
      }
    }
  }

  // Collect all recurring schedule IDs for visits without booking orders
  const recurringScheduleIds = visits
    .filter((v) => !v.bookingOrderId && !v.prepaidPackageId && v.recurringScheduleId)
    .map((v) => v.recurringScheduleId)
    .filter((id): id is string => id !== null);

  // Fetch all active recurring scope versions in one query
  const recurringScopeMap = new Map<string, number>();
  if (recurringScheduleIds.length > 0) {
    const { data: scopeVersions, error } = await supabase
      .from("recurring_scope_versions")
      .select("recurring_schedule_id,approved_base_amount")
      .in("recurring_schedule_id", recurringScheduleIds)
      .eq("status", "active");

    if (!error) {
      for (const scope of scopeVersions ?? []) {
        if (scope.approved_base_amount !== null) {
          recurringScopeMap.set(scope.recurring_schedule_id, Number(scope.approved_base_amount));
        }
      }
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
    let booking = visit.bookingOrderId ? bookingOrdersMap.get(visit.bookingOrderId) : null;
    const prepaidPkg = visit.prepaidPackageId ? prepaidPackagesMap.get(visit.prepaidPackageId) : null;
    const recurringApprovedBase = visit.recurringScheduleId ? recurringScopeMap.get(visit.recurringScheduleId) ?? null : null;

    // If no direct booking but have prepaid package, get the package's booking
    if (!booking && prepaidPkg) {
      booking = bookingOrdersMap.get(prepaidPkg.booking_order_id) ?? null;
    }

    const snapshot = booking?.pricing_snapshot;
    const input = snapshot?.input;
    const snapshotResult = snapshot?.result;

    // Determine booking type
    const isPrepaidPackage = booking?.booking_type === "prepaid_package" || visit.prepaidPackageId !== null;
    const frequency = booking?.frequency ?? visit.frequency ?? input?.frequency ?? null;
    const isRecurring = !isPrepaidPackage && (visit.recurringScheduleId !== null || (frequency !== null && frequency !== "one_time"));
    const isAgreedQuote = isAgreedQuoteSnapshot(snapshot ?? null);

    // Determine booked total based on type
    let bookedTotal: number | null = null;
    if (isPrepaidPackage) {
      // For prepaid visits, use effective_price_per_visit
      bookedTotal = prepaidPkg?.effective_price_per_visit ?? booking?.effective_price_per_visit ?? null;
    } else if (isRecurring && recurringApprovedBase !== null) {
      // For recurring visits, use approved base amount
      bookedTotal = recurringApprovedBase;
    } else {
      // For one-time, use calculated_total
      bookedTotal = booking?.calculated_total ?? null;
    }

    // Extract property details from pricing snapshot if available
    const bedrooms = input?.rooms?.bedrooms ?? null;
    const fullBathrooms = input?.rooms?.fullBathrooms ?? null;
    const squareFeet = input?.squareFeet ?? null;

    // Determine move package level
    const movePackageLevel: "basic" | "complete" | null =
      input?.cleaningType === "move" ? (input?.movePackageLevel ?? snapshotResult?.movePackageLevel ?? "basic") : null;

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
      isPrepaidPackage,
      isRecurring,
      effectivePricePerVisit: prepaidPkg?.effective_price_per_visit ?? booking?.effective_price_per_visit ?? null,
      recurringApprovedBaseAmount: recurringApprovedBase,
    });
  }

  return result;
}
