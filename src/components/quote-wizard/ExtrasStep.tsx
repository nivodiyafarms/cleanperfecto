"use client";

import CustomizeSection from "./CustomizeSection";
import { hasAnyExtras } from "./extras-selection";
import type { AddOnSelection } from "./map-form-to-raw-input";
import type { WizardFormState } from "./wizard-types";
import LayoutNoteField from "./LayoutNoteField";
import { layoutNotePrompt, layoutNoteTrigger } from "@/lib/pricing/layout-note";

function layoutInputFromForm(formState: WizardFormState) {
  const sqft = Number(formState.squareFeet.trim());
  return {
    bedrooms: formState.bedrooms,
    fullBathrooms: formState.fullBathrooms,
    halfBathrooms: formState.halfBathrooms,
    squareFeet: formState.squareFeet.trim() !== "" && Number.isFinite(sqft) ? sqft : undefined,
  };
}

/** Trigger-specific prompt for Step 3, or null when no layout/overall guardrail applies. */
export function extrasStepLayoutNotePrompt(formState: WizardFormState): string | null {
  return layoutNotePrompt(layoutInputFromForm(formState));
}

/** True when Step 1's home trips the unusual bathroom-ratio or square-footage guardrail. */
export function extrasStepNeedsLayoutNote(formState: WizardFormState): boolean {
  return layoutNoteTrigger(layoutInputFromForm(formState)) !== null;
}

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
  /** Submits the quote with the current Step 3 selection (empty when nothing is selected). */
  onGetQuote: () => void;
  /** Optional layout note (unusual bathroom/square-footage layouts) — saved with the quote request. */
  layoutNote?: string;
  onLayoutNoteChange?: (note: string) => void;
}

/** Label of the single Step 3 primary button. */
export function extrasStepPrimaryLabel(selection: AddOnSelection, editing: boolean): string {
  if (editing) return "Update My Quote";
  return hasAnyExtras(selection) ? "Get My Quote" : "Skip & Get My Quote";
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
  layoutNote = "",
  onLayoutNoteChange,
}: ExtrasStepProps) {
  const primaryLabel = extrasStepPrimaryLabel(selection, editing);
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

      {!editing && onLayoutNoteChange && extrasStepNeedsLayoutNote(formState) && (
        <LayoutNoteField
          id="wizard-layout-note"
          value={layoutNote}
          onChange={onLayoutNoteChange}
          disabled={submitting}
          prompt={extrasStepLayoutNotePrompt(formState)}
        />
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

      {/* Same action bar as Step 2: Back + one primary button. */}
      <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={onBack}
          disabled={submitting}
          className="inline-flex min-h-12 items-center justify-center rounded-full border border-border px-6 py-3 text-sm font-medium text-foreground transition-colors hover:border-secondary disabled:opacity-60"
        >
          Back
        </button>
        <button
          type="button"
          onClick={onGetQuote}
          disabled={submitting}
          data-testid="extras-step-primary"
          className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full bg-primary px-8 py-3.5 text-base font-semibold text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-70 sm:flex-none"
        >
          {submitting ? (editing ? "Updating your quote…" : "Calculating your estimate…") : primaryLabel}
        </button>
      </div>
    </div>
  );
}
