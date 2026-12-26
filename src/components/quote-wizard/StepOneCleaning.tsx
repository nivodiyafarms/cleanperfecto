"use client";

import { useEffect, useId, useState } from "react";
import type { CleaningType, Condition, MoveDirection } from "@/lib/pricing/types";
import FirstCleaningOfferBadge from "@/components/hero/FirstCleaningOfferBadge";
import { validateStepOne } from "./step-validation";
import type { WizardFormState, WizardPropertyType } from "./wizard-types";

const PROPERTY_OPTIONS: { id: WizardPropertyType; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "apartment", label: "Apartment" },
  { id: "airbnb", label: "Airbnb" },
];

const CLEANING_OPTIONS: { id: CleaningType; label: string; blurb: string }[] = [
  { id: "standard", label: "Standard", blurb: "Routine maintenance clean" },
  { id: "deep", label: "Deep", blurb: "Built-up dirt & grime" },
  { id: "move", label: "Move-In/Move-Out", blurb: "Empty-property reset" },
];

const MOVE_DIRECTION_OPTIONS: { id: MoveDirection; label: string }[] = [
  { id: "move_in", label: "Move-In" },
  { id: "move_out", label: "Move-Out" },
];

const BEDROOM_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "Studio" },
  { value: 1, label: "1" },
  { value: 2, label: "2" },
  { value: 3, label: "3" },
  { value: 4, label: "4" },
  { value: 5, label: "5+" },
];

const FULL_BATH_OPTIONS: { value: number; label: string }[] = [
  { value: 1, label: "1" },
  { value: 2, label: "2" },
  { value: 3, label: "3" },
  { value: 4, label: "4+" },
];

const HALF_BATH_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "0" },
  { value: 1, label: "1" },
  { value: 2, label: "2+" },
];

export type QuoteCondition = Exclude<Condition, "light">;

/** Customer-facing explanations. Internal multipliers are never shown. */
export const CONDITION_EXPLANATIONS: Record<QuoteCondition, string> = {
  moderate: "Regularly maintained home (for example, cleaned bi-weekly) with everyday dust and no heavy buildup.",
  heavy: "Noticeable grease, dirt, or moderate buildup that needs extra scrubbing.",
  extensive: "Heavy buildup requiring extra time and deep attention.",
};

export const CONDITION_WALKTHROUGH_NOTE =
  "Our cleaning team will verify your home's condition during the initial walkthrough. If additional cleaning is required, any price adjustment will be discussed with you before work begins.";

const CONDITION_LABELS: Record<QuoteCondition, string> = {
  moderate: "Moderate",
  heavy: "Heavy",
  extensive: "Extensive",
};

/** Standard offers Moderate/Heavy; Deep and Move-In/Out also offer Extensive. Light is no longer offered. */
export function conditionOptionsForCleaningType(cleaningType: CleaningType): QuoteCondition[] {
  return cleaningType === "standard" ? ["moderate", "heavy"] : ["moderate", "heavy", "extensive"];
}

function OptionPills<T extends string | number>({
  options,
  selected,
  onSelect,
  ariaLabel,
}: {
  options: { value: T; label: string }[];
  selected: T;
  onSelect: (value: T) => void;
  ariaLabel: string;
}) {
  return (
    <div role="group" aria-label={ariaLabel} className="flex flex-wrap gap-2">
      {options.map((option) => {
        const isSelected = option.value === selected;
        return (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelect(option.value)}
            className={`min-h-11 min-w-11 rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
              isSelected
                ? "border-secondary bg-secondary text-foreground"
                : "border-border bg-white text-muted hover:border-secondary/50 hover:text-foreground"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

interface StepOneCleaningProps {
  formState: WizardFormState;
  onFieldChange: <K extends keyof WizardFormState>(key: K, value: WizardFormState[K]) => void;
  onContinue: () => void;
  showErrors: boolean;
  nowIso: string;
}

export default function StepOneCleaning({
  formState,
  onFieldChange,
  onContinue,
  showErrors,
  nowIso,
}: StepOneCleaningProps) {
  const errors = validateStepOne(formState.zip, formState.squareFeet);
  // Which condition's explanation pop-up is open. Moderate is preselected
  // without opening anything, so this starts null.
  const [openInfo, setOpenInfo] = useState<QuoteCondition | null>(null);
  const infoId = useId();

  useEffect(() => {
    if (!showErrors) return;
    if (errors.squareFeet) {
      document.getElementById("wizard-sqft")?.focus();
    } else if (errors.zip) {
      document.getElementById("wizard-zip")?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showErrors]);

  useEffect(() => {
    if (!openInfo) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenInfo(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openInfo]);

  const conditionOptions = conditionOptionsForCleaningType(formState.cleaningType);

  return (
    <div className="mx-auto max-w-2xl">

      <div className="mb-6">
        <FirstCleaningOfferBadge nowIso={nowIso} />
      </div>

      <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
        Tell us about your cleaning
      </h1>

      <div className="mt-8 flex flex-col gap-7">
        <div>
          <p className="mb-2.5 text-sm font-medium text-foreground">Property</p>
          <OptionPills
            options={PROPERTY_OPTIONS.map((o) => ({ value: o.id, label: o.label }))}
            selected={formState.propertyType}
            onSelect={(value) => onFieldChange("propertyType", value)}
            ariaLabel="Property type"
          />
        </div>

        <div>
          <p className="mb-2.5 text-sm font-medium text-foreground">Cleaning type</p>
          <div role="group" aria-label="Cleaning type" className="grid gap-2.5 sm:grid-cols-3">
            {CLEANING_OPTIONS.map((option) => {
              const isSelected = option.id === formState.cleaningType;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setOpenInfo(null);
                    onFieldChange("cleaningType", option.id);
                  }}
                  className={`rounded-2xl border px-4 py-3 text-left transition-colors ${
                    isSelected
                      ? "border-secondary bg-secondary/10"
                      : "border-border bg-white hover:border-secondary/50"
                  }`}
                >
                  <p className="text-sm font-semibold text-foreground">{option.label}</p>
                  <p className="mt-0.5 text-xs text-muted">{option.blurb}</p>
                </button>
              );
            })}
          </div>
        </div>

        {formState.cleaningType === "move" && (
          <div>
            <p className="mb-2.5 text-sm font-medium text-foreground">Move-In or Move-Out?</p>
            <OptionPills
              options={MOVE_DIRECTION_OPTIONS.map((o) => ({ value: o.id, label: o.label }))}
              selected={formState.moveDirection}
              onSelect={(value) => onFieldChange("moveDirection", value)}
              ariaLabel="Move-In or Move-Out"
            />
          </div>
        )}

        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <p className="mb-2.5 text-sm font-medium text-foreground">Bedrooms</p>
            <OptionPills
              options={BEDROOM_OPTIONS}
              selected={formState.bedrooms}
              onSelect={(value) => onFieldChange("bedrooms", value)}
              ariaLabel="Bedrooms"
            />
          </div>
          <div>
            <p className="mb-2.5 text-sm font-medium text-foreground">Full bathrooms</p>
            <OptionPills
              options={FULL_BATH_OPTIONS}
              selected={formState.fullBathrooms}
              onSelect={(value) => onFieldChange("fullBathrooms", value)}
              ariaLabel="Full bathrooms"
            />
          </div>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <p className="mb-2.5 text-sm font-medium text-muted">Half bathrooms</p>
            <OptionPills
              options={HALF_BATH_OPTIONS}
              selected={formState.halfBathrooms}
              onSelect={(value) => onFieldChange("halfBathrooms", value)}
              ariaLabel="Half bathrooms"
            />
          </div>
          <div>
            <label htmlFor="wizard-sqft" className="mb-2.5 block text-sm font-medium text-foreground">
              Approx. home size <span className="text-red-600" aria-hidden="true">*</span>
            </label>
            <input
              id="wizard-sqft"
              name="square-footage"
              type="text"
              inputMode="numeric"
              required
              placeholder="e.g. 1,200 sq. ft."
              value={formState.squareFeet}
              onChange={(event) => onFieldChange("squareFeet", event.target.value.replace(/[^\d]/g, ""))}
              aria-invalid={showErrors && Boolean(errors.squareFeet) ? true : undefined}
              aria-describedby={showErrors && errors.squareFeet ? "wizard-sqft-error" : undefined}
              className="w-full rounded-xl border border-border bg-white px-4 py-3 text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
            {showErrors && errors.squareFeet ? (
              <p id="wizard-sqft-error" role="alert" className="mt-1.5 text-sm text-red-600">
                {errors.squareFeet}
              </p>
            ) : (
              <p className="mt-1.5 text-xs text-muted">Required — helps us price your estimate accurately</p>
            )}
          </div>
        </div>

        <div>
          <p className="mb-2.5 text-sm font-medium text-foreground">Condition</p>
          <div role="group" aria-label="Condition" className="grid gap-2.5 sm:grid-cols-3">
            {conditionOptions.map((id) => {
              const isSelected = id === formState.condition;
              const isOpen = openInfo === id;
              return (
                <div
                  key={id}
                  className={`flex items-stretch rounded-2xl border transition-colors ${
                    isSelected
                      ? "border-secondary bg-secondary/10"
                      : "border-border bg-white hover:border-secondary/50"
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      onFieldChange("condition", id);
                      setOpenInfo(id);
                    }}
                    className="min-h-12 flex-1 rounded-l-2xl px-4 py-3 text-left text-sm font-semibold text-foreground"
                  >
                    {CONDITION_LABELS[id]}
                  </button>
                  <button
                    type="button"
                    aria-label={`What does ${CONDITION_LABELS[id]} mean?`}
                    aria-expanded={isOpen}
                    aria-controls={isOpen ? `${infoId}-${id}` : undefined}
                    onClick={() => setOpenInfo(isOpen ? null : id)}
                    className="flex min-h-12 min-w-11 items-center justify-center rounded-r-2xl pr-2 text-muted hover:text-foreground"
                  >
                    <span
                      aria-hidden="true"
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-current text-xs font-semibold italic"
                    >
                      i
                    </span>
                  </button>
                </div>
              );
            })}
          </div>

          {openInfo && conditionOptions.includes(openInfo) && (
            <div
              id={`${infoId}-${openInfo}`}
              role="note"
              className="mt-3 flex items-start gap-3 rounded-xl border border-secondary/40 bg-secondary/10 px-4 py-3"
            >
              <p className="flex-1 text-sm text-foreground">
                <span className="font-semibold">{CONDITION_LABELS[openInfo]}: </span>
                {CONDITION_EXPLANATIONS[openInfo]}
              </p>
              <button
                type="button"
                aria-label="Close explanation"
                onClick={() => setOpenInfo(null)}
                className="-mr-1 -mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-lg leading-none text-muted hover:text-foreground"
              >
                ×
              </button>
            </div>
          )}

          <p className="mt-3 text-xs leading-relaxed text-muted">{CONDITION_WALKTHROUGH_NOTE}</p>
        </div>

        <div>
          <label htmlFor="wizard-zip" className="mb-2.5 block text-sm font-medium text-foreground">
            ZIP code
          </label>
          <input
            id="wizard-zip"
            name="zip"
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={5}
            value={formState.zip}
            onChange={(event) => onFieldChange("zip", event.target.value.replace(/[^\d]/g, ""))}
            aria-invalid={showErrors && Boolean(errors.zip) ? true : undefined}
            aria-describedby={showErrors && errors.zip ? "wizard-zip-error" : undefined}
            className="w-full max-w-xs rounded-xl border border-border bg-white px-4 py-3 text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
          {showErrors && errors.zip && (
            <p id="wizard-zip-error" role="alert" className="mt-1.5 text-sm text-red-600">
              {errors.zip}
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onContinue}
        className="mt-8 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-8 py-3.5 text-base font-medium text-foreground transition-colors hover:bg-secondary sm:w-auto"
      >
        Continue
      </button>
    </div>
  );
}
