import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdminQuoteDetail, type AdminQuoteBooking, type PricingSnapshotRow } from "@/lib/admin/queries/quotes";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { BOOKED_BOOKING_STATUSES, type AdminQuoteStatus } from "@/lib/admin/quotes/quote-status";
import { formatInstant, formatMoney } from "@/lib/admin/format";
import { extrasLinesFromSnapshot, formatExtraLine, type ExtraLine } from "@/lib/quote/extras-lines";
import { formatLeadSourceDisplay } from "@/lib/quote/lead-source-label";
import {
  formatAdminCompleteMoveLevelLine,
  formatCleaningServiceLabel,
  moveLevelFromSnapshot,
} from "@/lib/quote/move-service-label";
import { getFrequencyLabel, getConditionLabel, getPropertyTypeLabel } from "@/lib/admin/queries/booking-summary";

export const dynamic = "force-dynamic";

function statusClass(status: AdminQuoteStatus): string {
  if (status === "Booked") return "border-emerald-300 bg-emerald-50 text-emerald-800";
  if (status === "Not booked") return "border-border bg-background-alt text-muted";
  return "border-amber-300 bg-amber-50 text-amber-800";
}

function ExtrasList({ lines }: { lines: ExtraLine[] }) {
  if (lines.length === 0) return <p className="text-sm text-muted">None</p>;
  return (
    <ul className="list-inside list-disc space-y-1 text-sm text-foreground">
      {lines.map((line, index) => (
        <li key={`${line.label}-${index}`} className="break-words">
          {formatExtraLine(line)}
        </li>
      ))}
    </ul>
  );
}

function pickBookedBooking(bookings: AdminQuoteBooking[]): AdminQuoteBooking | null {
  const booked = bookings.filter((b) => BOOKED_BOOKING_STATUSES.has(b.status));
  return booked.length > 0 ? booked[booked.length - 1] : null;
}

function extrasSignature(lines: ExtraLine[]): string {
  return JSON.stringify(lines.map(formatExtraLine).sort());
}

/** Check if snapshot is an agreed quote */
function isAgreedQuoteSnapshot(snapshot: PricingSnapshotRow | null): boolean {
  if (!snapshot) return false;
  const rawSnapshot = snapshot as Record<string, unknown>;
  return rawSnapshot.agreedQuote != null;
}

/** Extract agreed quote metadata if available */
function getAgreedQuoteMeta(snapshot: PricingSnapshotRow | null): {
  baseAgreedPrice: number | null;
  addOnPricing: "additive" | "included" | null;
  addOnsTotal: number | null;
} | null {
  if (!snapshot) return null;
  const rawSnapshot = snapshot as Record<string, unknown>;
  const agreedQuote = rawSnapshot.agreedQuote as Record<string, unknown> | null | undefined;
  if (!agreedQuote) return null;
  return {
    baseAgreedPrice: typeof agreedQuote.baseAgreedPrice === "number" ? agreedQuote.baseAgreedPrice : null,
    addOnPricing: agreedQuote.addOnPricing as "additive" | "included" | null,
    addOnsTotal: typeof agreedQuote.addOnsTotal === "number" ? agreedQuote.addOnsTotal : null,
  };
}

export default async function AdminQuoteDetailPage({ params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const quote = await getAdminQuoteDetail(quoteId);
  if (!quote) notFound();

  const originalExtras = extrasLinesFromSnapshot(quote.pricingSnapshot);
  const booked = pickBookedBooking(quote.bookings);
  let linkedVisitId: string | null = null;
  if (booked) {
    const supabase = createSupabaseAdminClient();
    const { data: visitRow } = await supabase
      .from("service_visits")
      .select("id")
      .eq("booking_order_id", booked.id)
      .order("created_at", { ascending: true })
      .maybeSingle();
    linkedVisitId = visitRow?.id ? String(visitRow.id) : null;
  }
  const bookedExtras = booked ? extrasLinesFromSnapshot(booked.pricingSnapshot) : null;
  const changed =
    booked !== null &&
    bookedExtras !== null &&
    (extrasSignature(originalExtras) !== extrasSignature(bookedExtras) ||
      (booked.calculatedTotal !== null && quote.amount !== null && Math.abs(booked.calculatedTotal - quote.amount) > 0.004));

  // Extract pricing details from snapshot
  const quoteResult = quote.pricingSnapshot?.result ?? null;

  // Check if this is an agreed quote
  const isAgreedQuote = isAgreedQuoteSnapshot(quote.pricingSnapshot);
  const agreedQuoteMeta = getAgreedQuoteMeta(quote.pricingSnapshot);

  // Move service LEVEL (Basic/Complete) — not an add-on
  const moveLevel = moveLevelFromSnapshot(quote.pricingSnapshot);
  const service =
    quote.cleaningType === "standard" || quote.cleaningType === "deep" || quote.cleaningType === "move"
      ? formatCleaningServiceLabel({
          cleaningType: quote.cleaningType,
          moveDirection: moveLevel.moveDirection,
          movePackageLevel: moveLevel.movePackageLevel,
          includeCompleteNote: true,
        })
      : quote.serviceId ?? "—";
  const isMoveComplete = moveLevel.cleaningType === "move" && moveLevel.movePackageLevel === "complete";
  const moveCompleteUpgrade = moveLevel.moveCompleteUpgrade;

  // First-cleaning discount details
  const hasFirstCleaningDiscount = quoteResult?.discountProgram === "first_cleaning";
  const firstCleaningDiscount = hasFirstCleaningDiscount ? (quoteResult?.firstCleaningDiscount ?? null) : null;
  const firstCleaningDiscountPercent = hasFirstCleaningDiscount ? (quoteResult?.activeFirstCleaningOfferPercent ?? null) : null;

  // Internal calculated estimate (before customer-facing range)
  const internalCalculatedEstimate = quoteResult?.calculatedTotal ?? null;

  // Quoted range
  const quotedRangeLower = quoteResult?.range?.lower ?? null;
  const quotedRangeUpper = quoteResult?.range?.upper ?? null;

  const rows: [string, string][] = [
    ["Email", quote.email ?? "Not provided"],
    ["Phone", quote.phone ?? "Not provided"],
    ["Service address", quote.address || quote.zip || "Not provided"],
    ["Property type", getPropertyTypeLabel(quote.propertyType)],
    ["Cleaning type", service],
    ["Bedrooms / baths", `${quote.bedrooms ?? "—"} bd · ${quote.fullBathrooms ?? "—"} full · ${quote.halfBathrooms ?? 0} half`],
    ["Square feet", quote.squareFeet !== null ? String(quote.squareFeet) : "Not provided"],
    ["Condition", getConditionLabel(quote.condition)],
    ["Frequency", getFrequencyLabel(quote.frequency)],
    ["Estimate type", quote.estimateType ?? "Legacy quote (no instant estimate)"],
    ["Source", quote.entryChannel ?? "website"],
    ["How they heard about us", formatLeadSourceDisplay(quote.leadSource, quote.leadSourceDetail)],
    ["Referral code", quote.referralCode ?? "None"],
    ["Message", quote.message ?? "Not provided"],
    ["Quoted", formatInstant(quote.createdAt)],
  ];

  return (
    <div className="max-w-3xl">
      <Link href="/admin/quotes" className="inline-block min-h-[44px] min-w-[44px] py-2 text-sm text-secondary hover:underline">
        ← All quotes
      </Link>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="break-words text-xl font-semibold text-foreground">{quote.name}</h1>
        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${statusClass(quote.status)}`}>{quote.status}</span>
        {isAgreedQuote && (
          <span className="rounded-full border border-purple-300 bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-800">
            Agreed Quote
          </span>
        )}
      </div>
      <p className="mt-1 break-all text-xs text-muted">Quote ID: {quote.id}</p>
      {linkedVisitId && (
        <p className="mt-3">
          <Link href={`/admin/visits/${linkedVisitId}`} className="inline-flex min-h-[44px] items-center text-sm font-medium text-secondary hover:underline">
            Open linked service visit →
          </Link>
        </p>
      )}

      {/* Pricing Details Section - prominently displayed */}
      <section className="mt-6 rounded-2xl border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-base font-semibold text-foreground">Pricing details</h2>
        <dl className="mt-3 space-y-2 text-sm">
          {/* Original quoted range */}
          {quotedRangeLower !== null && quotedRangeUpper !== null && (
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">Original quoted range</dt>
              <dd className="font-medium text-foreground">
                {formatMoney(quotedRangeLower)}–{formatMoney(quotedRangeUpper)}
              </dd>
            </div>
          )}

          {/* First-cleaning discount */}
          {hasFirstCleaningDiscount && firstCleaningDiscount !== null && (
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">
                First-cleaning discount
                {firstCleaningDiscountPercent && ` (${firstCleaningDiscountPercent}%)`}
              </dt>
              <dd className="text-emerald-700">
                {formatMoney(firstCleaningDiscount)}
                <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-800">Applied</span>
              </dd>
            </div>
          )}

          {/* Complete move LEVEL (not an add-on) — admin price breakdown */}
          {isMoveComplete && (
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">
                {formatAdminCompleteMoveLevelLine({
                  moveDirection: moveLevel.moveDirection,
                  upgradeAmount: moveCompleteUpgrade,
                  includedInAgreedPrice: isAgreedQuote,
                })}
              </dt>
              <dd className="text-foreground">
                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-800">Service level</span>
              </dd>
            </div>
          )}

          {/* Internal calculated estimate */}
          {internalCalculatedEstimate !== null && (
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">Internal calculated estimate</dt>
              <dd className="text-foreground">{formatMoney(internalCalculatedEstimate)}</dd>
            </div>
          )}

          {/* Explanatory note: only mention booked total when that row is shown */}
          {internalCalculatedEstimate !== null && (
            <p className="mt-2 text-xs text-muted">
              The internal estimate is used to calculate the quoted range.
              {booked &&
                booked.savedBookingTotal !== null &&
                booked.bookingType !== "prepaid_package" &&
                booked.frequency === "one_time" &&
                " The booked total reflects the customer's booking price."}
            </p>
          )}

          {/* Booked total — uses savedBookingTotal (calculated_total), not quoteDisplayAmount */}
          {booked &&
            booked.savedBookingTotal !== null &&
            booked.bookingType !== "prepaid_package" &&
            booked.frequency === "one_time" && (
            <div className="flex flex-wrap items-center justify-between gap-x-2 border-t border-border pt-2 mt-2">
              <dt className="font-medium text-foreground">Booked total</dt>
              <dd className="font-semibold text-foreground">{formatMoney(booked.savedBookingTotal)}</dd>
            </div>
          )}

          {/* Original quoted amount (legacy or when no booking) */}
          {!booked && quote.amount !== null && (
            <div className="flex flex-wrap items-center justify-between gap-x-2 border-t border-border pt-2 mt-2">
              <dt className="font-medium text-foreground">Quoted amount</dt>
              <dd className="font-semibold text-foreground">{formatMoney(quote.amount)}</dd>
            </div>
          )}
        </dl>

        {/* Note: Move calculation breakdown removed per user request - unreliable when reconstructing
            pricing from intermediate snapshot values. The displayed totals (quoted range, internal estimate,
            booked total) are the authoritative saved amounts. */}

        {/* Agreed quote details */}
        {isAgreedQuote && agreedQuoteMeta && (
          <div className="mt-4 rounded-lg border border-purple-200 bg-purple-50 p-3">
            <p className="text-xs font-medium text-purple-800">Agreed Quote Details</p>
            <dl className="mt-2 space-y-1 text-xs">
              {agreedQuoteMeta.baseAgreedPrice !== null && (
                <div className="flex flex-wrap justify-between gap-x-2">
                  <dt className="text-purple-700">Negotiated service price</dt>
                  <dd className="font-medium text-purple-900">{formatMoney(agreedQuoteMeta.baseAgreedPrice)}</dd>
                </div>
              )}
              {agreedQuoteMeta.addOnPricing && (
                <div className="flex flex-wrap justify-between gap-x-2">
                  <dt className="text-purple-700">Add-on pricing</dt>
                  <dd className="text-purple-900">{agreedQuoteMeta.addOnPricing === "additive" ? "Added separately" : "Included in agreed price"}</dd>
                </div>
              )}
              {agreedQuoteMeta.addOnsTotal !== null && agreedQuoteMeta.addOnsTotal > 0 && (
                <div className="flex flex-wrap justify-between gap-x-2">
                  <dt className="text-purple-700">Add-ons total</dt>
                  <dd className="text-purple-900">{formatMoney(agreedQuoteMeta.addOnsTotal)}</dd>
                </div>
              )}
            </dl>
          </div>
        )}
      </section>

      <section className="mt-4 rounded-2xl border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-base font-semibold text-foreground">Quote details</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="break-words text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {!changed && (
        <section className="mt-4 rounded-2xl border border-border bg-surface p-4 sm:p-5">
          <h2 className="text-base font-semibold text-foreground">Original quoted extras</h2>
          <div className="mt-3">
            <ExtrasList lines={originalExtras} />
          </div>
          {booked && <p className="mt-3 text-xs text-muted">Booked with the same extras and total.</p>}
        </section>
      )}

      {changed && booked && bookedExtras && (
        <section className="mt-4 rounded-2xl border border-border bg-surface p-4 sm:p-5">
          <h2 className="text-base font-semibold text-foreground">Original quote vs. booked</h2>
          <p className="mt-1 text-xs text-muted">The customer changed their extras or frequency before booking.</p>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl bg-background-alt p-3">
              <p className="text-sm font-medium text-foreground">Original quote</p>
              <div className="mt-2">
                <ExtrasList lines={originalExtras} />
              </div>
              <p className="mt-3 text-sm">
                Total: <span className="font-semibold">{quote.amount !== null ? formatMoney(quote.amount) : "—"}</span>
              </p>
            </div>
            <div className="rounded-xl bg-background-alt p-3">
              <p className="text-sm font-medium text-foreground">As booked</p>
              <div className="mt-2">
                <ExtrasList lines={bookedExtras} />
              </div>
              <p className="mt-3 text-sm">
                Total: <span className="font-semibold">{booked.calculatedTotal !== null ? formatMoney(booked.calculatedTotal) : "—"}</span>
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="mt-4 rounded-2xl border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-base font-semibold text-foreground">Linked bookings</h2>
        {quote.bookings.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No booking started from this quote.</p>
        ) : (
          <ul className="mt-2 divide-y divide-border text-sm">
            {quote.bookings.map((booking) => (
              <li key={booking.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span className="break-all text-foreground">{booking.id}</span>
                <span className="text-muted">
                  {booking.bookingType} · {booking.status} · {booking.calculatedTotal !== null ? formatMoney(booking.calculatedTotal) : "—"} ·{" "}
                  {formatInstant(booking.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
