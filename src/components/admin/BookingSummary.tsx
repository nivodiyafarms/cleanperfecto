import Link from "next/link";
import type { BookingSummaryData } from "@/lib/admin/queries/booking-summary";
import { formatMoney } from "@/lib/admin/format";

interface BookingSummaryProps {
  data: BookingSummaryData;
  /** Show expanded view with all details (default: true) */
  expanded?: boolean;
  /** Show customer contact info (email, phone, address) */
  showContact?: boolean;
  /** Show "View full quote" link */
  showQuoteLink?: boolean;
}

/**
 * Reusable booking summary card for admin pages.
 * Displays booked total, quoted range, property details, package/add-ons,
 * discounts, and customer contact info.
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
  const hasExtras = data.extras.length > 0;
  const isMoveComplete = data.movePackageLevel === "complete";

  // Build package label
  let packageLabel: string | null = null;
  if (isMoveComplete) {
    packageLabel = "Complete Move-In/Move-Out";
  } else if (data.isPrepaidPackage && data.visitCount) {
    packageLabel = `${data.visitCount}-Visit Prepaid Package`;
  }

  return (
    <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
      <h2 className="text-base font-semibold text-foreground">Booking Summary</h2>

      {/* Service type header */}
      <div className="mt-3">
        <p className="font-medium text-foreground">{data.cleaningTypeLabel}</p>
        <p className="text-sm text-muted">
          {packageLabel && <span>{packageLabel} · </span>}
          {data.frequencyLabel}
          {data.visitNumber && <span> · Visit #{data.visitNumber}</span>}
        </p>
      </div>

      {/* Pricing section - always visible */}
      <div className="mt-4 space-y-2 rounded-xl bg-background-alt p-3">
        <p className="text-xs font-medium text-muted">Pricing</p>

        {hasQuotedRange && (
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted">Quoted range</span>
            <span className="text-foreground">
              {formatMoney(data.quotedRangeLower!)}–{formatMoney(data.quotedRangeUpper!)}
            </span>
          </div>
        )}

        {hasDiscount && (
          <div className="flex items-center justify-between text-sm">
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

        {hasBookedTotal && (
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-foreground">
              {data.isPrepaidPackage ? "Package total" : "Booked total"}
            </span>
            <span className="font-semibold text-foreground">{formatMoney(data.bookedTotal!)}</span>
          </div>
        )}

        {!hasBookedTotal && !hasQuotedRange && (
          <p className="text-sm text-muted">Price unavailable</p>
        )}

        {data.isPrepaidPackage && data.effectivePricePerVisit !== null && (
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted">Per-visit value</span>
            <span className="text-foreground">{formatMoney(data.effectivePricePerVisit)}</span>
          </div>
        )}
      </div>

      {/* Package & Add-ons section */}
      {(isMoveComplete || hasExtras) && expanded && (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-medium text-muted">Package & Add-ons</p>
          <ul className="space-y-1 text-sm">
            {isMoveComplete && data.moveCompleteUpgrade !== null && (
              <li className="flex items-center justify-between">
                <span className="text-foreground">Complete Move-In/Move-Out</span>
                <span className="text-foreground">
                  {formatMoney(data.moveCompleteUpgrade)}
                  <span className="ml-1 rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-800">Included</span>
                </span>
              </li>
            )}
            {data.extras.map((line, index) => (
              <li key={`${line.label}-${index}`} className="flex items-center justify-between">
                <span className="text-foreground">
                  {line.label}
                  {line.quantityLabel && <span className="text-muted"> ({line.quantityLabel})</span>}
                </span>
                <span className="text-foreground">
                  {line.customQuote ? (
                    <span className="text-muted">Custom quote</span>
                  ) : line.amount !== null ? (
                    <>
                      {line.startingAt && "from "}
                      {formatMoney(line.amount)}
                      {line.kind === "included" && (
                        <span className="ml-1 rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-800">Included</span>
                      )}
                    </>
                  ) : (
                    "—"
                  )}
                </span>
              </li>
            ))}
          </ul>
          {(isMoveComplete || hasExtras) && (
            <p className="text-xs text-muted">
              Package and selected extras are already included in the booked total.
            </p>
          )}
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
            {data.halfBathrooms !== null && data.halfBathrooms > 0 && (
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
                  <a href={`tel:${data.customerPhone}`} className="text-secondary hover:underline">
                    {data.customerPhone}
                  </a>
                </dd>
              </div>
            )}
            {data.customerEmail && (
              <div>
                <dt className="sr-only">Email</dt>
                <dd>
                  <a href={`mailto:${data.customerEmail}`} className="text-secondary hover:underline">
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
            {data.customerMessage && (
              <div className="mt-2 rounded-lg bg-background-alt p-2">
                <dt className="text-xs text-muted">Customer message</dt>
                <dd className="mt-1 whitespace-pre-wrap text-foreground">{data.customerMessage}</dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {/* View full quote link */}
      {showQuoteLink && data.quoteRequestId && (
        <div className="mt-4">
          <Link
            href={`/admin/quotes/${data.quoteRequestId}`}
            className="text-sm font-medium text-secondary hover:underline"
          >
            View full quote →
          </Link>
        </div>
      )}
    </div>
  );
}

/**
 * Compact booking summary for list views.
 */
export function BookingSummaryCompact({
  data,
}: {
  data: {
    cleaningTypeLabel: string;
    frequencyLabel: string;
    bookedTotal: number | null;
    quotedRangeUpper: number | null;
    movePackageLevel: "basic" | "complete" | null;
    visitNumber: number | null;
    bedrooms: number | null;
    fullBathrooms: number | null;
    serviceCity: string | null;
    serviceState: string | null;
    serviceZip: string | null;
  };
}) {
  const hasPrice = data.bookedTotal !== null;
  const isMoveComplete = data.movePackageLevel === "complete";

  return (
    <div className="text-sm">
      <div className="flex items-baseline gap-2">
        {hasPrice && <span className="font-semibold text-foreground">{formatMoney(data.bookedTotal!)}</span>}
        {!hasPrice && data.quotedRangeUpper !== null && (
          <span className="text-muted">~{formatMoney(data.quotedRangeUpper)}</span>
        )}
        {!hasPrice && data.quotedRangeUpper === null && (
          <span className="text-muted">Price unavailable</span>
        )}
      </div>
      <p className="text-muted">
        {data.cleaningTypeLabel}
        {isMoveComplete && " · Complete"}
        {data.visitNumber && ` · Visit #${data.visitNumber}`}
      </p>
      {(data.bedrooms !== null || data.fullBathrooms !== null) && (
        <p className="text-muted">
          {data.bedrooms !== null && `${data.bedrooms} Bed`}
          {data.bedrooms !== null && data.fullBathrooms !== null && " · "}
          {data.fullBathrooms !== null && `${data.fullBathrooms} Bath`}
        </p>
      )}
      {(data.serviceCity || data.serviceState || data.serviceZip) && (
        <p className="text-muted">
          {[data.serviceCity, data.serviceState, data.serviceZip].filter(Boolean).join(", ")}
        </p>
      )}
      <p className="text-muted">{data.frequencyLabel}</p>
    </div>
  );
}
