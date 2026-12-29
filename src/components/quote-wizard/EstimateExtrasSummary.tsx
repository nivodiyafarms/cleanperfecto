import {
  formatCustomerIncludedLine,
  formatCustomerSeparateQuoteLine,
  formatExtraLine,
  partitionCustomerExtraLines,
  type ExtraLine,
} from "@/lib/quote/extras-lines";

interface EstimateExtrasSummaryProps {
  /** Server-priced extras for the CURRENT selection (original submission or latest edit). */
  extras: ExtraLine[] | undefined;
  /** True while an edited selection is being re-priced. */
  pending?: boolean;
  onEditExtras: () => void;
}

const INCLUDED_IN_TOTAL_NOTE = "All items listed above are already included in your total.";

/** Step 4 summary of the selected extras — replaces the repeated extras picker. */
export default function EstimateExtrasSummary({ extras, pending, onEditExtras }: EstimateExtrasSummaryProps) {
  const { includedInPrice, separateQuote } = partitionCustomerExtraLines(extras ?? []);
  const hasExtras = includedInPrice.length > 0 || separateQuote.length > 0;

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
              <p className="text-xs font-medium text-muted">Included in your price</p>
              <ul className="mt-1 divide-y divide-border">
                {includedInPrice.map((line, index) => (
                  <li key={`included-${line.label}-${index}`} className="py-2 text-foreground">
                    {formatCustomerIncludedLine(line)}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">{INCLUDED_IN_TOTAL_NOTE}</p>
            </div>
          )}
          {separateQuote.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted">Additional services requiring a separate quote</p>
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
      <span className="sr-only">
        {[
          ...includedInPrice.map(formatCustomerIncludedLine),
          ...separateQuote.map(formatCustomerSeparateQuoteLine),
          // Keep admin-style amounts in sr-only for accessibility parity with prior markup
          ...(extras ?? []).map(formatExtraLine),
        ].join(", ")}
      </span>
    </div>
  );
}
