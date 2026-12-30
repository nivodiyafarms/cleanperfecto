import { formatInstant } from "@/lib/admin/format";
import { formatMarketingChannelLabel, isAttributionRecord } from "@/lib/attribution/labels";
import type { AttributionRecord } from "@/lib/attribution/types";
import { formatLeadSourceDisplay } from "@/lib/quote/lead-source-label";

interface MarketingSourceSectionProps {
  attribution: AttributionRecord | null | undefined;
  leadSource?: string | null;
  leadSourceDetail?: string | null;
  /** When false, hide the customer-reported source row (e.g. booking page already shows it nearby). */
  showCustomerReported?: boolean;
  className?: string;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <dt className="text-muted">{label}</dt>
      <dd className="text-foreground">{value}</dd>
    </div>
  );
}

/**
 * Compact admin "Marketing Source" block for quote and booking detail pages.
 * Technical UTM details stay collapsed; raw gclid is hidden unless expanded.
 */
export default function MarketingSourceSection({
  attribution,
  leadSource,
  leadSourceDetail,
  showCustomerReported = true,
  className = "mt-6",
}: MarketingSourceSectionProps) {
  const record = isAttributionRecord(attribution) ? attribution : null;

  return (
    <section className={`${className} rounded-2xl border border-border bg-surface p-4 sm:p-5`}>
      <h2 className="text-base font-semibold text-foreground">Marketing Source</h2>
      {!record ? (
        <p className="mt-3 text-sm text-muted">Not tracked</p>
      ) : (
        <dl className="mt-3 space-y-2 text-sm">
          <Row label="Channel" value={formatMarketingChannelLabel(record.channel)} />
          {record.utmCampaign && <Row label="Campaign" value={record.utmCampaign} />}
          {record.landingPath && <Row label="Landing page" value={record.landingPath} />}
          <Row label="First visit" value={formatInstant(record.firstVisitAt)} />
          {record.referringDomain && <Row label="Referring domain" value={record.referringDomain} />}

          <details className="mt-3 rounded-lg border border-border bg-background-alt/60 p-3">
            <summary className="cursor-pointer text-sm font-medium text-foreground">Technical UTM details</summary>
            <dl className="mt-3 space-y-2 text-sm">
              <Row label="utm_source" value={record.utmSource ?? "—"} />
              <Row label="utm_medium" value={record.utmMedium ?? "—"} />
              <Row label="utm_campaign" value={record.utmCampaign ?? "—"} />
              <Row label="utm_term" value={record.utmTerm ?? "—"} />
              <Row label="utm_content" value={record.utmContent ?? "—"} />
              {record.gclid ? (
                <details className="pt-1">
                  <summary className="cursor-pointer text-xs text-muted">Show Google click ID (gclid)</summary>
                  <p className="mt-1 break-all font-mono text-xs text-foreground">{record.gclid}</p>
                </details>
              ) : (
                <Row label="gclid" value="—" />
              )}
            </dl>
          </details>
        </dl>
      )}

      {showCustomerReported && (
        <div className="mt-4 border-t border-border pt-3 text-sm">
          <p className="text-xs text-muted">Customer-reported source</p>
          <p className="mt-1 text-foreground">{formatLeadSourceDisplay(leadSource, leadSourceDetail)}</p>
        </div>
      )}
    </section>
  );
}

/** Small channel badge for the admin Quotes list. */
export function MarketingChannelBadge({ attribution }: { attribution: AttributionRecord | null | undefined }) {
  const record = isAttributionRecord(attribution) ? attribution : null;
  const label = formatMarketingChannelLabel(record?.channel);
  const tone = record
    ? "border-secondary/30 bg-background-alt text-foreground"
    : "border-border bg-background-alt text-muted";
  return (
    <span className={`inline-block max-w-full truncate rounded-full border px-2 py-0.5 text-xs font-medium ${tone}`} title={label}>
      {label}
    </span>
  );
}
