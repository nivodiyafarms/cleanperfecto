import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdminQuoteDetail, type AdminQuoteBooking } from "@/lib/admin/queries/quotes";
import { BOOKED_BOOKING_STATUSES, type AdminQuoteStatus } from "@/lib/admin/quotes/quote-status";
import { formatInstant, formatMoney } from "@/lib/admin/format";
import { extrasLinesFromSnapshot, formatExtraLine, type ExtraLine } from "@/lib/quote/extras-lines";
import { getInstantQuoteCleaningTypeLabel } from "@/lib/instant-quote/email/labels";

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

export default async function AdminQuoteDetailPage({ params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const quote = await getAdminQuoteDetail(quoteId);
  if (!quote) notFound();

  const originalExtras = extrasLinesFromSnapshot(quote.pricingSnapshot);
  const booked = pickBookedBooking(quote.bookings);
  const bookedExtras = booked ? extrasLinesFromSnapshot(booked.pricingSnapshot) : null;
  const changed =
    booked !== null &&
    bookedExtras !== null &&
    (extrasSignature(originalExtras) !== extrasSignature(bookedExtras) ||
      (booked.calculatedTotal !== null && quote.amount !== null && Math.abs(booked.calculatedTotal - quote.amount) > 0.004));

  const service =
    quote.cleaningType === "standard" || quote.cleaningType === "deep" || quote.cleaningType === "move"
      ? getInstantQuoteCleaningTypeLabel(quote.cleaningType)
      : quote.serviceId ?? "—";

  const rows: [string, string][] = [
    ["Email", quote.email ?? "Not provided"],
    ["Phone", quote.phone ?? "Not provided"],
    ["Service address", quote.address || quote.zip || "Not provided"],
    ["Property type", quote.propertyType ?? "Not provided"],
    ["Cleaning type", service],
    ["Bedrooms / baths", `${quote.bedrooms ?? "—"} bd · ${quote.fullBathrooms ?? "—"} full · ${quote.halfBathrooms ?? "—"} half`],
    ["Square feet", quote.squareFeet !== null ? String(quote.squareFeet) : "Not provided"],
    ["Condition", quote.condition ?? "Not provided"],
    ["Frequency", quote.frequency ?? "Not provided"],
    ["Estimate type", quote.estimateType ?? "Legacy quote (no instant estimate)"],
    ["Source", quote.entryChannel ?? "website"],
    ["Lead source", quote.leadSource ?? "Not provided"],
    ["Referral code", quote.referralCode ?? "None"],
    ["Message", quote.message ?? "Not provided"],
    ["Quoted", formatInstant(quote.createdAt)],
  ];

  return (
    <div>
      <Link href="/admin/quotes" className="text-sm text-secondary hover:underline">
        ← All quotes
      </Link>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="break-words text-xl font-semibold text-foreground">{quote.name}</h1>
        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${statusClass(quote.status)}`}>{quote.status}</span>
      </div>
      <p className="mt-1 break-all text-xs text-muted">Quote ID: {quote.id}</p>

      <section className="mt-6 rounded-2xl border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-base font-semibold text-foreground">Quote details</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="break-words text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm">
          <span className="text-muted">Original quoted amount: </span>
          <span className="font-semibold text-foreground">{quote.amount !== null ? formatMoney(quote.amount) : "—"}</span>
        </p>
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
