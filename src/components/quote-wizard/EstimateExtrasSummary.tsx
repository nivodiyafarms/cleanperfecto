import { formatExtraLine, type ExtraLine } from "@/lib/quote/extras-lines";

interface EstimateExtrasSummaryProps {
  /** Server-priced extras for the CURRENT selection (original submission or latest edit). */
  extras: ExtraLine[] | undefined;
  /** True while an edited selection is being re-priced. */
  pending?: boolean;
  onEditExtras: () => void;
}

/** Step 4 summary of the selected extras — replaces the repeated extras picker. */
export default function EstimateExtrasSummary({ extras, pending, onEditExtras }: EstimateExtrasSummaryProps) {
  const hasExtras = Boolean(extras && extras.length > 0);
  return (
    <div className="mt-6 rounded-3xl border border-border bg-white p-5 sm:p-6" data-testid="estimate-extras-summary">
      <div className="flex items-center justify-between gap-3">
        <p className="text-base font-semibold text-foreground">Your optional extras</p>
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
        <ul className="mt-3 divide-y divide-border text-sm">
          {extras!.map((line, index) => (
            <li key={`${line.label}-${index}`} className="flex justify-between gap-3 py-2">
              <span className="min-w-0 break-words text-foreground">
                {line.label}
                {line.quantityLabel ? ` — ${line.quantityLabel}` : ""}
              </span>
              <span className="shrink-0 text-muted">
                {line.customQuote ? "Custom quote" : line.amount !== null ? `${line.startingAt ? "from " : ""}$${line.amount.toFixed(2)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted">No optional extras selected.</p>
      )}
      <span className="sr-only">{extras?.map(formatExtraLine).join(", ")}</span>
    </div>
  );
}
