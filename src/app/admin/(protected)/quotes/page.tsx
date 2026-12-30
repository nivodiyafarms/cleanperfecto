import Link from "next/link";
import { MarketingChannelBadge } from "@/components/admin/MarketingSourceSection";
import { listAdminQuotes } from "@/lib/admin/queries/quotes";
import { parsePage, type AdminQuoteStatus } from "@/lib/admin/quotes/quote-status";
import { formatInstant, formatMoney } from "@/lib/admin/format";
import { listAdminPaymentReviews } from "@/lib/admin/queries/payment-reviews";
import { PaymentReviewBadge, PaymentReviewFilterList, PaymentReviewWarning } from "@/components/admin/PaymentReviewNotice";
import { getInstantQuoteCleaningTypeLabel } from "@/lib/instant-quote/email/labels";

export const dynamic = "force-dynamic";

function statusClass(status: AdminQuoteStatus): string {
  if (status === "Booked") return "border-emerald-300 bg-emerald-50 text-emerald-800";
  if (status === "Not booked") return "border-border bg-background-alt text-muted";
  return "border-amber-300 bg-amber-50 text-amber-800";
}

function StatusPill({ status }: { status: AdminQuoteStatus }) {
  return <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${statusClass(status)}`}>{status}</span>;
}

function serviceLabel(cleaningType: string | null, serviceId: string | null): string {
  if (cleaningType === "standard" || cleaningType === "deep" || cleaningType === "move") {
    return getInstantQuoteCleaningTypeLabel(cleaningType);
  }
  return serviceId ?? "—";
}

function pageHref(search: string, page: number): string {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/admin/quotes?${qs}` : "/admin/quotes";
}

export default async function AdminQuotesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[]; review?: string | string[] }>;
}) {
  const params = await searchParams;
  const search = (Array.isArray(params.q) ? params.q[0] : params.q) ?? "";
  const page = parsePage(params.page);
  const reviews = await listAdminPaymentReviews();
  if (params.review === "1") {
    return (
      <div>
        <h1 className="text-xl font-semibold text-foreground">Quotes</h1>
        <PaymentReviewFilterList reviews={reviews} />
      </div>
    );
  }
  const heldQuotes = new Set(reviews.map((review) => review.quoteId));
  const result = await listAdminQuotes({ search, page });

  return (
    <div>
      <h1 className="text-xl font-semibold text-foreground">Quotes</h1>
      <p className="mt-1 text-sm text-muted">Every quote request, with its selected extras and booking outcome.</p>
      <PaymentReviewWarning reviews={reviews} />

      <form method="get" action="/admin/quotes" role="search" className="mt-4 flex flex-col gap-2 sm:flex-row">
        <label htmlFor="admin-quotes-search" className="sr-only">
          Search quotes
        </label>
        <input
          id="admin-quotes-search"
          type="search"
          name="q"
          defaultValue={search}
          placeholder="Search name, email, phone, or ZIP"
          className="min-h-11 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm sm:max-w-sm"
        />
        <button type="submit" className="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90">
          Search
        </button>
        {search && (
          <Link href="/admin/quotes" className="inline-flex min-h-11 items-center px-2 text-sm text-secondary underline-offset-2 hover:underline">
            Clear
          </Link>
        )}
      </form>

      <p className="mt-3 text-xs text-muted">
        {result.total} quote{result.total === 1 ? "" : "s"}
        {search ? ` matching “${search}”` : ""} · Page {result.page} of {result.totalPages}
      </p>

      {result.items.length === 0 ? (
        <p className="mt-6 text-sm text-muted">No quotes found.</p>
      ) : (
        <>
          {/* Mobile: stacked cards */}
          <ul className="mt-4 divide-y divide-border rounded-2xl border border-border bg-surface md:hidden">
            {result.items.map((quote) => (
              <li key={quote.id}>
                <Link href={`/admin/quotes/${quote.id}`} className="block p-4 text-sm hover:bg-background-alt">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 break-words font-medium text-foreground">{quote.name}</p>
                    <StatusPill status={quote.status} />
                  </div>
                  {heldQuotes.has(quote.id) && <div className="mt-2"><PaymentReviewBadge /></div>}
                  <p className="mt-1 break-words text-muted">{quote.email ?? quote.phone ?? "No contact on file"}</p>
                  <div className="mt-1 flex flex-wrap justify-between gap-x-3 text-muted">
                    <span>{serviceLabel(quote.cleaningType, quote.serviceId)}</span>
                    <span className="font-medium text-foreground">{quote.amount !== null ? formatMoney(quote.amount) : "—"}</span>
                  </div>
                  <div className="mt-2">
                    <MarketingChannelBadge attribution={quote.attribution} />
                  </div>
                  <p className="mt-1 text-xs text-muted">{formatInstant(quote.createdAt)}</p>
                </Link>
              </li>
            ))}
          </ul>

          {/* Desktop: table */}
          <div className="mt-4 hidden overflow-x-auto rounded-2xl border border-border bg-surface md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-background-alt text-xs uppercase text-muted">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Service</th>
                  <th className="px-4 py-3">Channel</th>
                  <th className="px-4 py-3">Quote date</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.items.map((quote) => (
                  <tr key={quote.id} className="hover:bg-background-alt">
                    <td className="px-4 py-3">
                      <Link href={`/admin/quotes/${quote.id}`} className="font-medium text-foreground hover:underline">
                        {quote.name}
                      </Link>
                      <p className="text-xs text-muted">{[quote.email, quote.phone].filter(Boolean).join(" · ") || "No contact on file"}</p>
                    </td>
                    <td className="px-4 py-3">
                      {serviceLabel(quote.cleaningType, quote.serviceId)}
                      {quote.entryChannel === "admin" && <span className="ml-1 text-xs text-muted">(admin)</span>}
                    </td>
                    <td className="px-4 py-3">
                      <MarketingChannelBadge attribution={quote.attribution} />
                    </td>
                    <td className="px-4 py-3">{formatInstant(quote.createdAt)}</td>
                    <td className="px-4 py-3">{quote.amount !== null ? formatMoney(quote.amount) : "—"}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={quote.status} />
                      {heldQuotes.has(quote.id) && <div className="mt-1"><PaymentReviewBadge /></div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {result.totalPages > 1 && (
        <nav aria-label="Quotes pagination" className="mt-4 flex items-center justify-between gap-3 text-sm">
          {result.page > 1 ? (
            <Link href={pageHref(search, result.page - 1)} className="min-h-11 rounded-lg border border-border px-4 py-2">
              Previous
            </Link>
          ) : (
            <span />
          )}
          {result.page < result.totalPages ? (
            <Link href={pageHref(search, result.page + 1)} className="min-h-11 rounded-lg border border-border px-4 py-2">
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
