import Link from "next/link";
import type { BookingSummaryData, BookingTypeKind } from "@/lib/admin/queries/booking-summary";
import { formatMoney } from "@/lib/admin/format";
import { formatLeadSourceDisplay } from "@/lib/quote/lead-source-label";
import { formatAdminCompleteMoveLevelLine } from "@/lib/quote/move-service-label";
import { AdminPricingBreakdownPanel } from "@/components/admin/AdminPricingBreakdown";
import type { AmountToCollectDisplay } from "@/lib/admin/financial-visibility";

function formatAmountToCollect(display: AmountToCollectDisplay): string {
  if (display.kind === "processing") return display.label;
  return formatMoney(display.amount);
}

interface BookingSummaryProps {
  data: BookingSummaryData;
  /** Show expanded view with all details (default: true) */
  expanded?: boolean;
  /** Show customer contact info (email, phone, address) */
  showContact?: boolean;
  /** Show "View full quote" link */
  showQuoteLink?: boolean;
}

/** Format booking type for display */
function formatBookingType(kind: BookingTypeKind, isRecurring: boolean, visitNumber: number | null): string {
  switch (kind) {
    case "prepaid_package":
      return visitNumber ? `Prepaid · Visit #${visitNumber}` : "Prepaid Package";
    case "agreed_quote":
      return "Agreed Quote";
    case "recurring":
      return visitNumber ? `Recurring · Visit #${visitNumber}` : "Recurring";
    case "one_time":
      return "One-time";
    default:
      return isRecurring ? "Recurring" : "One-time";
  }
}

/**
 * Reusable booking summary card for admin pages.
 * Displays booked total, quoted range, property details, package/add-ons,
 * discounts, and customer contact info.
 *
 * PRICING DISPLAY:
 * - Shows booking's calculated_total as the authoritative "Booked total"
 * - For prepaid packages, shows per-visit coverage separately
 * - Marks agreed quotes distinctly
 * - Shows Complete move LEVEL in the service/price breakdown (not under add-ons)
 */
export function BookingSummary({
  data,
  expanded = true,
  showContact = true,
  showQuoteLink = true,
}: BookingSummaryProps) {
  const hasBookedTotal = data.bookedTotal !== null;
  const hasQuotedRange = data.quotedRangeLower !== null && data.quotedRangeUpper !== null;
  const hasDiscount = data.firstCleaningDiscount !== null && data.firstCleaningDiscount > 0;
  const isMoveComplete = data.movePackageLevel === "complete";

  // Complete / folded-interior lines are service-level, not add-ons
  const filteredBookedExtras = data.bookedExtras.filter(
    (line) => line.kind !== "move_package" && line.kind !== "included"
  );
  const filteredQuoteExtras = data.originalQuotedExtras.filter(
    (line) => line.kind !== "move_package" && line.kind !== "included"
  );

  // Use booked extras if available, otherwise fall back to quote extras
  // Never substitute quote extras when booking snapshot explicitly contains no extras
  const hasBookingSnapshot = data.bookedExtras.length > 0 || data.bookedTotal !== null;
  const filteredExtras = hasBookingSnapshot ? filteredBookedExtras : filteredQuoteExtras;
  const isQuoteExtrasFallback = !hasBookingSnapshot && filteredQuoteExtras.length > 0;
  const hasExtras = filteredExtras.length > 0;
  const leadSourceDisplay = formatLeadSourceDisplay(data.leadSource, data.leadSourceDetail);

  // Build package/booking type label
  const bookingTypeLabel = formatBookingType(data.bookingTypeKind, data.isRecurring, data.visitNumber);

  return (
    <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
      <h2 className="text-base font-semibold text-foreground">Booking Summary</h2>

      {/* Service type header */}
      <div className="mt-3">
        <p className="font-medium text-foreground">{data.cleaningTypeLabel}</p>
        <p className="text-sm text-muted">
          {bookingTypeLabel}
          {data.frequencyLabel && data.bookingTypeKind !== "one_time" && ` · ${data.frequencyLabel}`}
        </p>
        {data.isAgreedQuote && (
          <span className="mt-1 inline-block rounded bg-purple-100 px-1.5 py-0.5 text-xs font-medium text-purple-800">
            Agreed Quote
          </span>
        )}
      </div>

      {/* Pricing section - always visible */}
      <div className="mt-4 space-y-2 rounded-xl bg-background-alt p-3">
        <p className="text-xs font-medium text-muted">Pricing</p>

        {hasQuotedRange && (
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
            <span className="text-muted">Quoted range</span>
            <span className="text-foreground">
              {formatMoney(data.quotedRangeLower!)}–{formatMoney(data.quotedRangeUpper!)}
            </span>
          </div>
        )}

        {hasDiscount && (
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
            <span className="text-muted">
              First-cleaning discount
              {data.firstCleaningDiscountPercent && ` (${data.firstCleaningDiscountPercent}%)`}
            </span>
            <span className="text-emerald-700">
              −{formatMoney(data.firstCleaningDiscount!)}
              <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-800">Applied</span>
            </span>
          </div>
        )}

        {isMoveComplete && (
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
            <span className="text-muted">
              {formatAdminCompleteMoveLevelLine({
                moveDirection: data.moveDirection,
                upgradeAmount: data.moveCompleteUpgrade,
                includedInAgreedPrice: data.isAgreedQuote,
              })}
            </span>
            <span className="rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-800">Service level</span>
          </div>
        )}

        {/* Booked total — one-time / agreed only; prepaid/recurring use sections below */}
        {hasBookedTotal && !data.isPrepaidPackage && !data.isRecurring && (
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
            <span className="font-medium text-foreground">Booked total</span>
            <span className="font-semibold text-foreground">{formatMoney(data.bookedTotal!)}</span>
          </div>
        )}

        {(data.isPrepaidPackage || data.isRecurring) && (
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
            <span className="font-medium text-foreground">Amount to collect</span>
            <span className="font-semibold text-foreground">
              {data.prepaidSummary
                ? formatAmountToCollect(data.prepaidSummary.amountToCollect)
                : data.recurringSummary
                  ? formatAmountToCollect(data.recurringSummary.amountToCollect)
                  : data.listPriceDisplay.label}
            </span>
          </div>
        )}

        {!hasBookedTotal && !hasQuotedRange && !data.isPrepaidPackage && !data.isRecurring && (
          <p className="text-sm text-muted">{data.listPriceDisplay.label}</p>
        )}
      </div>

      {/* Prepaid package summary — Batch 2 */}
      {data.prepaidSummary && expanded && (
        <div className="mt-4 space-y-2 rounded-xl bg-background-alt p-3">
          <p className="text-xs font-medium text-muted">Package summary</p>
          <dl className="space-y-1 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">Package paid</dt>
              <dd className="text-foreground">
                {data.prepaidSummary.packagePaidVerified && data.prepaidSummary.packagePaid != null
                  ? formatMoney(data.prepaidSummary.packagePaid)
                  : "Not verified"}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">Total visits</dt>
              <dd className="text-foreground">{data.prepaidSummary.totalVisits}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">Visits used</dt>
              <dd className="text-foreground">{data.prepaidSummary.visitsUsed}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">Visits remaining</dt>
              <dd className="text-foreground">{data.prepaidSummary.visitsRemaining}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">Value per visit</dt>
              <dd className="text-foreground">{formatMoney(data.prepaidSummary.valuePerVisit)}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">Payment coverage</dt>
              <dd className="text-foreground">{data.prepaidSummary.paymentCoverage}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">Additional services</dt>
              <dd className="text-foreground">{formatMoney(data.prepaidSummary.additionalServices)}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="font-medium text-foreground">Amount to collect</dt>
              <dd className="font-semibold text-foreground">
                {formatAmountToCollect(data.prepaidSummary.amountToCollect)}
              </dd>
            </div>
          </dl>
        </div>
      )}

      {/* Recurring plan summary — Batch 2 */}
      {data.recurringSummary && expanded && (
        <div className="mt-4 space-y-2 rounded-xl bg-background-alt p-3">
          <p className="text-xs font-medium text-muted">Recurring cleaning</p>
          <dl className="space-y-1 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">Frequency</dt>
              <dd className="text-foreground">{data.recurringSummary.frequencyLabel}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">Schedule</dt>
              <dd className="text-foreground">{data.recurringSummary.scheduleLabel}</dd>
            </div>
            {data.recurringSummary.firstVisitPrice != null && (
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="text-muted">First visit</dt>
                <dd className="text-foreground">{formatMoney(data.recurringSummary.firstVisitPrice)}</dd>
              </div>
            )}
            {data.recurringSummary.firstVisitDiscount != null && data.recurringSummary.firstVisitDiscount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="text-muted">First-visit discount</dt>
                <dd className="text-emerald-700">−{formatMoney(data.recurringSummary.firstVisitDiscount)}</dd>
              </div>
            )}
            {data.recurringSummary.regularVisitPrice != null && (
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="text-muted">Regular visit price</dt>
                <dd className="text-foreground">{formatMoney(data.recurringSummary.regularVisitPrice)}</dd>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="text-muted">This-visit extras</dt>
              <dd className="text-foreground">{formatMoney(data.recurringSummary.thisVisitExtras)}</dd>
            </div>
            {data.recurringSummary.currentVisitTotal != null && (
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <dt className="text-muted">Current visit total</dt>
                <dd className="text-foreground">{formatMoney(data.recurringSummary.currentVisitTotal)}</dd>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="font-medium text-foreground">Amount to collect</dt>
              <dd className="font-semibold text-foreground">
                {formatAmountToCollect(data.recurringSummary.amountToCollect)}
              </dd>
            </div>
          </dl>
        </div>
      )}

      {/* Add-ons only — Complete move level is shown above as the service level */}
      {hasExtras && expanded && (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-medium text-muted">
            {isQuoteExtrasFallback ? "Originally quoted extras" : "Add-ons"}
          </p>
          <ul className="space-y-1 text-sm">
            {filteredExtras.map((line, index) => (
              <li key={`${line.label}-${index}`} className="flex flex-wrap items-center justify-between gap-x-2">
                <span className="min-w-0 break-words text-foreground">
                  {line.label}
                  {line.quantityLabel && <span className="text-muted"> ({line.quantityLabel})</span>}
                </span>
                <span className="flex-shrink-0 text-foreground">
                  {line.customQuote ? (
                    <span className="text-muted">Custom quote</span>
                  ) : line.amount !== null ? (
                    <>
                      {line.startingAt && "from "}
                      {formatMoney(line.amount)}
                    </>
                  ) : (
                    "—"
                  )}
                </span>
              </li>
            ))}
          </ul>
          {!isQuoteExtrasFallback && (
            <p className="text-xs text-muted">Selected extras are already included in the booked total.</p>
          )}
        </div>
      )}

      {/* Selection changed indicator (extras and/or Move Basic↔Complete level) */}
      {data.extrasChanged && expanded && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2">
          <p className="text-xs font-medium text-amber-800">
            Selections changed from original quote
          </p>
          <p className="mt-1 text-xs text-amber-700">
            The customer modified their selections before booking.
          </p>
        </div>
      )}

      {/* Property details section */}
      {expanded && (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-medium text-muted">Property details</p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            {data.bedrooms !== null && (
              <>
                <dt className="text-muted">Bedrooms</dt>
                <dd className="text-foreground">{data.bedrooms}</dd>
              </>
            )}
            {data.fullBathrooms !== null && (
              <>
                <dt className="text-muted">Full bathrooms</dt>
                <dd className="text-foreground">{data.fullBathrooms}</dd>
              </>
            )}
            {/* Show half bathrooms even when zero */}
            {data.halfBathrooms !== null && (
              <>
                <dt className="text-muted">Half bathrooms</dt>
                <dd className="text-foreground">{data.halfBathrooms}</dd>
              </>
            )}
            {data.squareFeet !== null && (
              <>
                <dt className="text-muted">Home size</dt>
                <dd className="text-foreground">{data.squareFeet.toLocaleString()} sq ft</dd>
              </>
            )}
            {data.conditionLabel && data.conditionLabel !== "—" && (
              <>
                <dt className="text-muted">Condition</dt>
                <dd className="text-foreground">{data.conditionLabel}</dd>
              </>
            )}
            {data.propertyTypeLabel && data.propertyTypeLabel !== "—" && (
              <>
                <dt className="text-muted">Property type</dt>
                <dd className="text-foreground">{data.propertyTypeLabel}</dd>
              </>
            )}
          </dl>
        </div>
      )}

      {/* Customer contact info */}
      {showContact && expanded && (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-medium text-muted">Customer details</p>
          <dl className="space-y-1 text-sm">
            <div>
              <dt className="sr-only">Name</dt>
              <dd className="font-medium text-foreground">{data.customerName}</dd>
            </div>
            {data.customerPhone && (
              <div>
                <dt className="sr-only">Phone</dt>
                <dd>
                  <a
                    href={`tel:${data.customerPhone}`}
                    className="inline-block min-h-[44px] min-w-[44px] py-2 text-secondary hover:underline"
                  >
                    {data.customerPhone}
                  </a>
                </dd>
              </div>
            )}
            {data.customerEmail && (
              <div>
                <dt className="sr-only">Email</dt>
                <dd>
                  <a
                    href={`mailto:${data.customerEmail}`}
                    className="inline-block min-h-[44px] min-w-[44px] break-all py-2 text-secondary hover:underline"
                  >
                    {data.customerEmail}
                  </a>
                </dd>
              </div>
            )}
            {data.serviceAddress && (
              <div>
                <dt className="sr-only">Service address</dt>
                <dd className="text-muted">{data.serviceAddress}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-muted">How they heard about us</dt>
              <dd className="text-foreground">{leadSourceDisplay}</dd>
            </div>
            {data.customerMessage && (
              <div className="mt-2 rounded-lg bg-background-alt p-2">
                <dt className="text-xs text-muted">Customer message</dt>
                <dd className="mt-1 whitespace-pre-wrap text-foreground">{data.customerMessage}</dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {/* Admin-only saved pricing_snapshot breakdown — Batch 2 */}
      {expanded && <AdminPricingBreakdownPanel breakdown={data.pricingBreakdown} />}

      {/* View full quote link */}
      {showQuoteLink && data.quoteRequestId && (
        <div className="mt-4">
          <Link
            href={`/admin/quotes/${data.quoteRequestId}`}
            className="inline-block min-h-[44px] min-w-[44px] py-2 text-sm font-medium text-secondary hover:underline"
          >
            View full quote →
          </Link>
        </div>
      )}
    </div>
  );
}
