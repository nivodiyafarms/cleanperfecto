import {
  formatCustomerIncludedLine,
  formatCustomerSeparateQuoteLine,
  partitionCustomerExtraLines,
  type ExtraLine,
} from "@/lib/quote/extras-lines";

interface EstimateExtrasSummaryProps {
  /** Server-priced extras for the CURRENT selection (original submission or latest edit). */
  extras: ExtraLine[] | undefined;
  /** True while an edited selection is being re-priced. */
  pending?: boolean;
  /**
   * When false (manual-review / no displayed total), extras are labeled
   * "Requested add-ons" and are never described as included in a price.
   * Defaults to true for automatic estimates that show a customer total.
   */
  hasDisplayedTotal?: boolean;
  onEditExtras: () => void;
}

const INCLUDED_IN_TOTAL_NOTE = "All items listed above are already included in your total.";
const INCLUDED_HEADING = "Included in your price";
const REQUESTED_HEADING = "Requested add-ons";
const SEPARATE_QUOTE_HEADING = "Additional services requiring a separate quote";

/** Step 4 summary of the selected extras — replaces the repeated extras picker. */
export default function EstimateExtrasSummary({
  extras,
  pending,
  hasDisplayedTotal = true,
  onEditExtras,
}: EstimateExtrasSummaryProps) {
  const { includedInPrice, separateQuote } = partitionCustomerExtraLines(extras ?? []);
  const hasExtras = includedInPrice.length > 0 || separateQuote.length > 0;
  const pricedHeading = hasDisplayedTotal ? INCLUDED_HEADING : REQUESTED_HEADING;
  const showIncludedNote = hasDisplayedTotal && includedInPrice.length > 0;

  const srOnlyParts = [
    ...(includedInPrice.length > 0 ? [pricedHeading, ...includedInPrice.map(formatCustomerIncludedLine)] : []),
    ...(showIncludedNote ? [INCLUDED_IN_TOTAL_NOTE] : []),
    ...(separateQuote.length > 0
      ? [SEPARATE_QUOTE_HEADING, ...separateQuote.map(formatCustomerSeparateQuoteLine)]
      : []),
  ];

  return (
    <div className="mt-6 rounded-3xl border border-border bg-white p-5 sm:p-6" data-testid="estimate-extras-summary">
      <div className="flex items-center justify-between gap-3">
        <p className="text-base font-semibold text-foreground">Your extras</p>
        <button
          type="button"
          onClick={onEditExtras}
          className="shrink-0 text-sm font-medium text-secondary underline underline-offset-2 hover:text-foreground"
        >
          Edit extras
        </button>
      </div>
      {pending ? (
        <p className="mt-3 text-sm text-muted">Updating your extras…</p>
      ) : hasExtras ? (
        <div className="mt-3 space-y-4 text-sm">
          {includedInPrice.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted">{pricedHeading}</p>
              <ul className="mt-1 divide-y divide-border">
                {includedInPrice.map((line, index) => (
                  <li key={`included-${line.label}-${index}`} className="py-2 text-foreground">
                    {formatCustomerIncludedLine(line)}
                  </li>
                ))}
              </ul>
              {showIncludedNote && <p className="mt-2 text-xs text-muted">{INCLUDED_IN_TOTAL_NOTE}</p>}
            </div>
          )}
          {separateQuote.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted">{SEPARATE_QUOTE_HEADING}</p>
              <ul className="mt-1 divide-y divide-border">
                {separateQuote.map((line, index) => (
                  <li key={`separate-${line.label}-${index}`} className="py-2 text-foreground">
                    {formatCustomerSeparateQuoteLine(line)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">No optional extras selected.</p>
      )}
      {srOnlyParts.length > 0 && <span className="sr-only">{srOnlyParts.join(", ")}</span>}
    </div>
  );
}
