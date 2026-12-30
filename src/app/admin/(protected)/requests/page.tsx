import Link from "next/link";
import { listRequestedServiceVisits } from "@/lib/admin/queries/service-visits";
import { batchResolveBookingSummaryForVisits, getCleaningTypeLabel } from "@/lib/admin/queries/booking-summary";
import { formatInstant } from "@/lib/admin/format";

export default async function AdminRequestsPage() {
  const requests = await listRequestedServiceVisits();

  // Batch-fetch booking summary data to avoid N+1 queries
  // Include prepaidPackageId and recurringScheduleId for correct classification
  const summaryMap = await batchResolveBookingSummaryForVisits(
    requests.map((r) => ({
      id: r.id,
      customerId: r.customerId,
      bookingOrderId: r.bookingOrderId,
      cleaningType: r.cleaningType,
      frequency: r.frequency,
      visitNumber: r.visitNumber,
      serviceCity: r.serviceCity,
      serviceState: r.serviceState,
      serviceZip: r.serviceZip,
      prepaidPackageId: r.prepaidPackageId,
      recurringScheduleId: r.recurringScheduleId,
    }))
  );

  return (
    <div>
      <h1 className="text-xl font-semibold text-foreground">Requests</h1>
      <p className="mt-1 text-sm text-muted">Visits customers have requested that CleanPerfecto hasn&apos;t confirmed yet.</p>

      {requests.length === 0 ? (
        <p className="mt-6 text-sm text-muted">No pending requests.</p>
      ) : (
        <ul className="mt-6 divide-y divide-border rounded-2xl border border-border bg-surface">
          {requests.map((visit) => {
            const summary = summaryMap.get(visit.id);
            const listPrice = summary?.listPriceDisplay;
            const cleaningTypeLabel = summary?.cleaningTypeLabel ?? getCleaningTypeLabel(visit.cleaningType);

            // Location parts (may be empty)
            const locationParts = [visit.serviceCity, visit.serviceState, summary?.serviceZip ?? visit.serviceZip].filter(Boolean);
            const hasLocation = locationParts.length > 0;

            return (
              <li key={visit.id}>
                <Link href={`/admin/requests/${visit.id}`} className="flex flex-col gap-1 p-4 text-sm hover:bg-background-alt sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-medium text-foreground">{visit.customerName}</span>
                      {listPrice && (listPrice.kind === "booked_price" || listPrice.kind === "final_total") && (
                        <span className="font-semibold text-foreground">{listPrice.label}</span>
                      )}
                      {listPrice && listPrice.kind === "scheduled_visit_price" && (
                        <span className="font-semibold text-foreground">{listPrice.label}</span>
                      )}
                      {listPrice && listPrice.kind === "covered_by_prepaid" && (
                        <span className="text-muted">{listPrice.label}</span>
                      )}
                      {listPrice && listPrice.kind === "quoted_range" && (
                        <span className="text-muted">{listPrice.label}</span>
                      )}
                      {(!listPrice || listPrice.kind === "price_not_yet_available") && (
                        <span className="text-muted">{listPrice?.label ?? "Price not yet available"}</span>
                      )}
                    </div>
                    <p className="text-muted">
                      {cleaningTypeLabel}
                      {visit.visitNumber ? ` · Visit #${visit.visitNumber}` : ""}
                      {summary?.isAgreedQuote && " · Agreed Quote"}
                    </p>
                    {(summary?.bedrooms != null || summary?.fullBathrooms != null) && (
                      <p className="text-muted">
                        {summary?.bedrooms != null && `${summary.bedrooms} Bed`}
                        {summary?.bedrooms != null && summary?.fullBathrooms != null && " · "}
                        {summary?.fullBathrooms != null && `${summary.fullBathrooms} Bath`}
                        {summary?.squareFeet != null && ` · ${summary.squareFeet.toLocaleString()} sq ft`}
                      </p>
                    )}
                    {/* Show frequency always, location when available */}
                    <p className="text-muted">
                      {hasLocation && `${locationParts.join(", ")} · `}
                      {summary?.frequencyLabel ?? "One-time"}
                    </p>
                  </div>
                  <div className="text-right text-muted sm:flex-shrink-0">
                    <p>{formatInstant(visit.requestedStartAt)}</p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
