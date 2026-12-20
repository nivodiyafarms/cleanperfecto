"use client";

import CustomizeSection from "./CustomizeSection";
import type { AddOnSelection } from "./map-form-to-raw-input";
import type { WizardFormState } from "./wizard-types";

interface ExtrasStepProps {
  formState: WizardFormState;
  selection: AddOnSelection;
  onSelectionChange: (selection: AddOnSelection) => void;
  /** Saved quote id when the customer came back from Step 4 to edit extras. */
  quoteId?: string;
  /** True when editing extras from the Step 4 estimate (button reads "Update My Quote"). */
  editing: boolean;
  submitting: boolean;
  error?: string | null;
  validationErrors?: string[];
  onBack: () => void;
  onGetQuote: () => void;
  onSkip: () => void;
}

/** Step 3 — dedicated Optional Extras screen. */
export default function ExtrasStep({
  formState,
  selection,
  onSelectionChange,
  quoteId,
  editing,
  submitting,
  error,
  validationErrors,
  onBack,
  onGetQuote,
  onSkip,
}: ExtrasStepProps) {
  const primaryLabel = editing ? "Update My Quote" : "Get My Quote";
  return (
    <div className="mx-auto max-w-2xl" data-testid="extras-step">
      <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Optional Extras</h1>
      <p className="mt-2 text-muted">Pay for what you need. Select your add-ons, priced separately.</p>

      {(error || (validationErrors && validationErrors.length > 0)) && (
        <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error ? (
            <p>{error}</p>
          ) : (
            <ul className="list-inside list-disc">
              {validationErrors?.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          )}
        </div>
      )}

      <div className="mt-2">
        <CustomizeSection
          variant="extras_step"
          formState={formState}
          quoteId={quoteId}
          initialSelection={selection}
          onSelectionChange={onSelectionChange}
        />
      </div>

      <div className="mt-8 flex flex-col gap-3">
        <button
          type="button"
          onClick={onGetQuote}
          disabled={submitting}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-8 py-3.5 text-base font-semibold text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-70"
        >
          {submitting ? (editing ? "Updating your quote…" : "Calculating your estimate…") : primaryLabel}
        </button>
        {!editing && (
          <button
            type="button"
            onClick={onSkip}
            disabled={submitting}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-full border-2 border-secondary bg-white px-8 py-3 text-base font-semibold text-secondary transition-colors hover:bg-secondary/10 disabled:cursor-not-allowed disabled:opacity-70"
          >
            Skip &amp; Get My Quote
          </button>
        )}
        <button
          type="button"
          onClick={onBack}
          disabled={submitting}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-full border border-border px-6 py-3 text-sm font-medium text-foreground transition-colors hover:border-secondary disabled:opacity-60 sm:w-auto sm:self-start"
        >
          Back
        </button>
      </div>
    </div>
  );
}
