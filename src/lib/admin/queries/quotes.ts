import "server-only";

import { isAttributionRecord } from "@/lib/attribution/labels";
import type { AttributionRecord } from "@/lib/attribution/types";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { CalculationInput, CalculationResult } from "@/lib/pricing/types";
import { ADMIN_QUOTES_PAGE_SIZE, deriveQuoteStatus, sanitizeQuoteSearch, type AdminQuoteStatus } from "@/lib/admin/quotes/quote-status";

export interface PricingSnapshotRow {
  input?: Partial<CalculationInput> | null;
  result?: Partial<CalculationResult> | null;
}

export interface AdminQuoteListItem {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  zip: string | null;
  propertyType: string | null;
  cleaningType: string | null;
  serviceId: string | null;
  entryChannel: string | null;
  estimateType: string | null;
  createdAt: string;
  amount: number | null;
  status: AdminQuoteStatus;
  attribution: AttributionRecord | null;
}

export interface AdminQuoteListResult {
  items: AdminQuoteListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const QUOTE_LIST_SELECT =
  "id,name,email,phone,zip,property_type,cleaning_type,service_id,entry_channel,estimate_type,status,created_at,calculated_total,display_range_upper,prepaid_package_total,attribution";

interface QuoteListRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  zip: string | null;
  property_type: string | null;
  cleaning_type: string | null;
  service_id: string | null;
  entry_channel: string | null;
  estimate_type: string | null;
  status: string | null;
  created_at: string;
  calculated_total: number | string | null;
  display_range_upper: number | string | null;
  prepaid_package_total: number | string | null;
  attribution: unknown;
}

function mapAttribution(value: unknown): AttributionRecord | null {
  return isAttributionRecord(value) ? value : null;
}

function num(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Customer-facing quoted amount: prepaid package total, else the displayed upper estimate, else the calculated total. */
export function quoteDisplayAmount(row: {
  prepaid_package_total: number | string | null;
  display_range_upper: number | string | null;
  calculated_total: number | string | null;
}): number | null {
  return num(row.prepaid_package_total) ?? num(row.display_range_upper) ?? num(row.calculated_total);
}

/**
 * Maps a booking_orders row into the two admin quote-page amounts:
 * - calculatedTotal: existing production display (Linked bookings / comparisons)
 * - savedBookingTotal: raw calculated_total for the one-time "Booked total" row
 */
export function mapAdminQuoteBookingTotals(row: {
  prepaid_package_total: number | string | null;
  display_range_upper: number | string | null;
  calculated_total: number | string | null;
}): { calculatedTotal: number | null; savedBookingTotal: number | null } {
  return {
    calculatedTotal: quoteDisplayAmount(row),
    savedBookingTotal: num(row.calculated_total),
  };
}

async function bookingStatusesByQuote(quoteIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (quoteIds.length === 0) return map;
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.from("booking_orders").select("quote_request_id,status").in("quote_request_id", quoteIds);
  if (error) throw new Error(`booking_orders lookup failed: ${error.message}`);
  for (const row of (data ?? []) as { quote_request_id: string | null; status: string }[]) {
    if (!row.quote_request_id) continue;
    const list = map.get(row.quote_request_id) ?? [];
    list.push(row.status);
    map.set(row.quote_request_id, list);
  }
  return map;
}

/** Read-only, paginated, searchable list of quote requests (newest first). */
export async function listAdminQuotes(options: { search?: string; page?: number }): Promise<AdminQuoteListResult> {
  const supabase = createSupabaseAdminClient();
  const pageSize = ADMIN_QUOTES_PAGE_SIZE;
  const search = sanitizeQuoteSearch(options.search);
  let page = options.page ?? 1;

  const build = () => {
    let query = supabase.from("quote_requests").select(QUOTE_LIST_SELECT, { count: "exact" });
    if (search) {
      const pattern = `%${search}%`;
      query = query.or(`name.ilike.${pattern},email.ilike.${pattern},phone.ilike.${pattern},zip.ilike.${pattern}`);
    }
    return query.order("created_at", { ascending: false });
  };

  const first = await build().range((page - 1) * pageSize, page * pageSize - 1);
  let data = first.data;
  let error = first.error;
  const count = first.count;
  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (page > totalPages) {
    page = totalPages;
    const retry = await build().range((page - 1) * pageSize, page * pageSize - 1);
    data = retry.data;
    error = retry.error;
  }
  if (error) throw new Error(`quote_requests list failed: ${error.message}`);

  const rows = (data ?? []) as QuoteListRow[];
  const bookings = await bookingStatusesByQuote(rows.map((row) => row.id));

  return {
    items: rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      zip: row.zip,
      propertyType: row.property_type,
      cleaningType: row.cleaning_type,
      serviceId: row.service_id,
      entryChannel: row.entry_channel,
      estimateType: row.estimate_type,
      createdAt: row.created_at,
      amount: quoteDisplayAmount(row),
      status: deriveQuoteStatus({ quoteStatus: row.status, bookingStatuses: bookings.get(row.id) ?? [] }),
      attribution: mapAttribution(row.attribution),
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export interface AdminQuoteBooking {
  id: string;
  status: string;
  bookingType: string;
  frequency: string;
  createdAt: string;
  /**
   * Existing production display amount for Linked bookings / original-vs-booked
   * comparisons: prepaid package total, else display range upper, else calculated_total.
   */
  calculatedTotal: number | null;
  /**
   * Authoritative saved booking_orders.calculated_total — used only for the
   * one-time / agreed one-time "Booked total" row (never for prepaid display).
   */
  savedBookingTotal: number | null;
  pricingSnapshot: PricingSnapshotRow | null;
  selectedAddOnIds: string[];
}

export interface AdminQuoteDetail {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  zip: string | null;
  propertyType: string | null;
  cleaningType: string | null;
  serviceId: string | null;
  entryChannel: string | null;
  estimateType: string | null;
  quoteStatus: string | null;
  createdAt: string;
  frequency: string | null;
  bedrooms: number | null;
  fullBathrooms: number | null;
  halfBathrooms: number | null;
  squareFeet: number | null;
  condition: string | null;
  address: string;
  message: string | null;
  leadSource: string | null;
  leadSourceDetail: string | null;
  referralCode: string | null;
  attribution: AttributionRecord | null;
  amount: number | null;
  pricingSnapshot: PricingSnapshotRow | null;
  status: AdminQuoteStatus;
  bookings: AdminQuoteBooking[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Read-only quote detail with its linked booking orders. Null when not found. */
export async function getAdminQuoteDetail(quoteId: string): Promise<AdminQuoteDetail | null> {
  if (!UUID.test(quoteId)) return null;
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("quote_requests")
    .select(
      `${QUOTE_LIST_SELECT},frequency,bedrooms,full_bathrooms,half_bathrooms,square_feet,condition,service_address_line1,service_address_line2,service_city,service_state,message,lead_source,lead_source_detail,referral_code,pricing_snapshot`
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (error) throw new Error(`quote_requests lookup failed: ${error.message}`);
  if (!data) return null;
  const row = data as unknown as QuoteListRow & {
    frequency: string | null;
    bedrooms: number | null;
    full_bathrooms: number | null;
    half_bathrooms: number | null;
    square_feet: number | null;
    condition: string | null;
    service_address_line1: string | null;
    service_address_line2: string | null;
    service_city: string | null;
    service_state: string | null;
    message: string | null;
    lead_source: string | null;
    lead_source_detail: string | null;
    referral_code: string | null;
    attribution: unknown;
    pricing_snapshot: PricingSnapshotRow | null;
  };

  const { data: bookingData, error: bookingError } = await supabase
    .from("booking_orders")
    .select("id,status,booking_type,frequency,created_at,calculated_total,display_range_upper,prepaid_package_total,pricing_snapshot,selected_add_on_ids")
    .eq("quote_request_id", quoteId)
    .order("created_at", { ascending: true });
  if (bookingError) throw new Error(`booking_orders lookup failed: ${bookingError.message}`);

  const bookings: AdminQuoteBooking[] = ((bookingData ?? []) as Record<string, unknown>[]).map((b) => {
    const totals = mapAdminQuoteBookingTotals({
      prepaid_package_total: b.prepaid_package_total as number | string | null,
      display_range_upper: b.display_range_upper as number | string | null,
      calculated_total: b.calculated_total as number | string | null,
    });
    return {
      id: String(b.id),
      status: String(b.status),
      bookingType: String(b.booking_type),
      frequency: String(b.frequency),
      createdAt: String(b.created_at),
      calculatedTotal: totals.calculatedTotal,
      savedBookingTotal: totals.savedBookingTotal,
      pricingSnapshot: (b.pricing_snapshot as PricingSnapshotRow | null) ?? null,
      selectedAddOnIds: Array.isArray(b.selected_add_on_ids) ? (b.selected_add_on_ids as string[]) : [],
    };
  });

  const address = [row.service_address_line1, row.service_address_line2, row.service_city, row.service_state, row.zip]
    .filter((part) => Boolean(part && String(part).trim()))
    .join(", ");

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    zip: row.zip,
    propertyType: row.property_type,
    cleaningType: row.cleaning_type,
    serviceId: row.service_id,
    entryChannel: row.entry_channel,
    estimateType: row.estimate_type,
    quoteStatus: row.status,
    createdAt: row.created_at,
    frequency: row.frequency,
    bedrooms: row.bedrooms,
    fullBathrooms: row.full_bathrooms,
    halfBathrooms: row.half_bathrooms,
    squareFeet: row.square_feet,
    condition: row.condition,
    address,
    message: row.message,
    leadSource: row.lead_source,
    leadSourceDetail: row.lead_source_detail,
    referralCode: row.referral_code,
    attribution: mapAttribution(row.attribution),
    amount: quoteDisplayAmount(row),
    pricingSnapshot: row.pricing_snapshot,
    status: deriveQuoteStatus({ quoteStatus: row.status, bookingStatuses: bookings.map((b) => b.status) }),
    bookings,
  };
}
