import Link from "next/link";
import type { AdminPaymentReview } from "@/lib/admin/queries/payment-reviews";
import { formatInstant, formatMoney } from "@/lib/admin/format";
import { PAYMENT_REVIEW_REASONS, PAYMENT_REVIEW_RESOLUTIONS } from "@/lib/booking/payment-review";

export const PAYMENT_REVIEW_LABEL = "Payment review required";

function money(amount: number | null, currency: string | null): string {
  if (amount === null) return "Not reported";
  const code = (currency ?? "usd").toLowerCase();
  return code === "usd" ? formatMoney(amount) : `${amount.toFixed(2)} ${code.toUpperCase()}`;
}

const reason = (r: AdminPaymentReview) => PAYMENT_REVIEW_REASONS[r.reasonCode] ?? r.reasonCode;

export function PaymentReviewBadge() {
  return <span className="inline-block rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-800">{PAYMENT_REVIEW_LABEL}</span>;
}

/** Warning shown above the Quotes list, covering every page of results. */
export function PaymentReviewWarning({ reviews }: { reviews: AdminPaymentReview[] }) {
  if (reviews.length === 0) return null;
  return (
    <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-900">
      <p>
        <strong>{PAYMENT_REVIEW_LABEL}:</strong> {reviews.length} held checkout{reviews.length === 1 ? "" : "s"}
      </p>
      <Link href="/admin/quotes?review=1" className="inline-flex min-h-11 items-center rounded-lg border border-red-300 bg-white px-4 font-medium">
        Show only these
      </Link>
    </div>
  );
}

export function PaymentReviewFilterList({ reviews }: { reviews: AdminPaymentReview[] }) {
  return (
    <section aria-label={PAYMENT_REVIEW_LABEL} className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PaymentReviewBadge />
        <Link href="/admin/quotes" className="inline-flex min-h-11 items-center text-sm text-secondary hover:underline">
          Show all quotes
        </Link>
      </div>
      {reviews.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No payments need review.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border rounded-2xl border border-border bg-surface">
          {reviews.map((r) => (
            <li key={r.id}>
              <Link href={`/admin/quotes/${r.quoteId}`} className="block p-4 text-sm hover:bg-background-alt">
                <p className="font-medium text-foreground">{r.customerName}</p>
                <p className="mt-1 text-red-800">{reason(r)}</p>
                <p className="mt-1 text-muted">
                  {r.mode === "payment" ? `Received ${money(r.receivedAmount, r.receivedCurrency)} · ` : "Card setup, no charge · "}
                  {formatInstant(r.receivedAt)} · {r.bookingStatus}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ReviewRows({ review: r, tone }: { review: AdminPaymentReview; tone: string }) {
  const paid = r.mode === "payment";
  const rows: [string, string][] = [
    ["Reason", reason(r)],
    ["Expected amount", paid ? `${money(r.expectedAmount, r.expectedCurrency)} before tax` : "No charge (card setup)"],
    ["Received amount", paid ? `${money(r.receivedAmount, r.receivedCurrency)}${r.receivedTax ? ` (includes ${money(r.receivedTax, r.receivedCurrency)} tax)` : ""}` : "None"],
    [paid ? "Payment date" : "Setup date", formatInstant(r.receivedAt)],
    ["Stripe reference", r.stripeReference],
    ["Booking", `${r.bookingOrderId} (${r.bookingStatus})`],
    ["Review ID", r.id],
  ];
  if (r.resolution) {
    rows.push(["Resolution", PAYMENT_REVIEW_RESOLUTIONS[r.resolution.type] ?? r.resolution.type], ["Resolved", formatInstant(r.resolution.resolvedAt)], ["Resolution note", r.resolution.reason]);
    if (r.resolution.refundId) rows.push(["Refund reference", r.resolution.refundId]);
  }
  return (
    <dl className={`mt-3 grid gap-x-4 gap-y-1 border-t pt-3 sm:grid-cols-[10rem_1fr] ${tone}`}>
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="font-medium">{label}</dt>
          <dd className="mb-1 break-all text-foreground sm:mb-0">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PaymentReviewDetails({ reviews }: { reviews: AdminPaymentReview[] }) {
  const open = reviews.filter((r) => !r.resolution);
  const resolved = reviews.filter((r) => r.resolution);
  return (
    <>
      {open.length > 0 && (
        <section aria-labelledby="payment-review-heading" className="mt-4 rounded-2xl border-2 border-red-300 bg-red-50 p-4 text-sm">
          <h2 id="payment-review-heading" className="text-base font-semibold text-red-900">{PAYMENT_REVIEW_LABEL}</h2>
          <p className="mt-1 text-red-900">This checkout was held. It was not fulfilled or refunded automatically, and new checkouts for this quote are blocked.</p>
          {open.map((r) => <ReviewRows key={r.id} review={r} tone="border-red-200 text-red-900" />)}
        </section>
      )}
      {resolved.length > 0 && (
        <section aria-labelledby="resolved-review-heading" className="mt-4 rounded-2xl border border-border bg-surface p-4 text-sm">
          <h2 id="resolved-review-heading" className="text-base font-semibold text-foreground">Resolved payment reviews</h2>
          {resolved.map((r) => <ReviewRows key={r.id} review={r} tone="border-border text-muted" />)}
        </section>
      )}
    </>
  );
}
