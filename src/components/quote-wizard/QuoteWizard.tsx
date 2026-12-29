"use client";

import { useEffect, useRef, useState } from "react";
import { SITE_CONTACT } from "@/lib/site-contact";
import { checkReferralCodeAction } from "@/lib/referrals/check-referral-code-action";
import type { ReferralCodeCheckResult } from "@/lib/referrals/check-referral-code-status";
import { createReferralCodeCheckTracker } from "@/lib/referrals/referral-code-feedback";
import { submitInstantQuoteRequest } from "@/lib/instant-quote/submit-instant-quote-request";
import { previewInstantQuoteCustomization } from "@/lib/instant-quote/preview-instant-quote-customization";
import type { ExtraLine } from "@/lib/quote/extras-lines";
import type { InstantQuoteCustomizationPreviewAutomatic } from "@/lib/instant-quote/preview-instant-quote-customization-result";
import type {
  InstantQuoteRequestAutomaticEstimate,
  InstantQuoteRequestManualReview,
} from "@/lib/instant-quote/instant-quote-request-result";
import { encodeCustomizationSelectionParams } from "@/lib/booking/customization-selection-params";
import CustomizeSection from "./CustomizeSection";
import EstimateResult from "./EstimateResult";
import EstimateExtrasSummary from "./EstimateExtrasSummary";
import ExtrasStep, { extrasStepLayoutNotePrompt, extrasStepNeedsLayoutNote } from "./ExtrasStep";
import QuoteProgressStepper from "./QuoteProgressStepper";
import { EMPTY_ADD_ON_SELECTION, mapWizardFormToRawInput, type AddOnSelection } from "./map-form-to-raw-input";
import { reconcileExtrasForCleaningType } from "./extras-selection";
import { isStepOneValid, isStepTwoValid } from "./step-validation";
import StepOneCleaning from "./StepOneCleaning";
import StepTwoContact from "./StepTwoContact";
import { DEFAULT_WIZARD_FORM_STATE, type WizardFormState } from "./wizard-types";

type WizardPhase = "step1" | "step2" | "step3" | "result";

type SubmitError = { stage: "validation"; errors: string[] } | { stage: "failed"; message: string };

const GENERIC_ERROR_MESSAGE = `We couldn't calculate your estimate right now. Please try again or contact CleanPerfecto at ${SITE_CONTACT.phoneDisplay}.`;

interface QuoteWizardProps {
  /** Server-rendered instant (ISO) for the offer badge — never from query params. */
  nowIso: string;
  initialReferralCode?: string;
  /** Optional sanitized city name from ?city= to pre-fill Step 2 (editable; never touches ZIP). */
  initialCity?: string;
}

export default function QuoteWizard({
  nowIso,
  initialReferralCode = "",
  initialCity = "",
}: QuoteWizardProps) {
  const [phase, setPhase] = useState<WizardPhase>("step1");
  const [formState, setFormState] = useState<WizardFormState>({
    ...DEFAULT_WIZARD_FORM_STATE,
    referralCode: initialReferralCode,
    city: initialCity,
  });
  const [step1Attempted, setStep1Attempted] = useState(false);
  const [step2Attempted, setStep2Attempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [result, setResult] = useState<
    InstantQuoteRequestAutomaticEstimate | InstantQuoteRequestManualReview | null
  >(null);
  /** Extras chosen on Step 3 (Optional Extras). Nothing is preselected by default. */
  const [wizardExtras, setWizardExtras] = useState<AddOnSelection>(EMPTY_ADD_ON_SELECTION);
  /** The extras the saved quote was submitted with (Step 3 → Step 4). */
  const [submittedExtras, setSubmittedExtras] = useState<AddOnSelection>(EMPTY_ADD_ON_SELECTION);
  /** Current Step 4 selection carried into "Continue to Booking". Starts as the submitted extras. */
  const [selection, setSelection] = useState<AddOnSelection>(EMPTY_ADD_ON_SELECTION);
  /** True while Step 3 is being used to edit extras from the Step 4 estimate. */
  const [editingExtras, setEditingExtras] = useState(false);
  /** Server-priced extras + estimate for an edited Step 4 selection (null = unchanged from submission). */
  /** Full server preview so the discount, "before discount" range and total all stay consistent. */
  const [revised, setRevised] = useState<InstantQuoteCustomizationPreviewAutomatic | null>(null);
  const [revisedPending, setRevisedPending] = useState(false);
  const [revisedError, setRevisedError] = useState<string | null>(null);
  /** Forces the Step 3 controls to remount with the current selection. */
  const [extrasStepKey, setExtrasStepKey] = useState(0);
  const [referralFeedback, setReferralFeedback] = useState<ReferralCodeCheckResult | null>(null);
  const [referralChecking, setReferralChecking] = useState(false);
  const [showContinueWithoutReferral, setShowContinueWithoutReferral] = useState(false);
  /** Optional note about an unusual bathroom/square-footage layout, asked on Step 3 and saved to quote_requests.message. */
  const [layoutNote, setLayoutNote] = useState("");

  const trackerRef = useRef(createReferralCodeCheckTracker());

  async function runReferralCheck(
    rawCode: string,
    options: { force?: boolean } = {}
  ): Promise<ReferralCodeCheckResult | null> {
    const tracker = trackerRef.current;
    const began = tracker.begin(rawCode, options);
    if (began.skip) {
      if (began.reason === "empty") {
        setReferralFeedback(null);
        setReferralChecking(false);
        setShowContinueWithoutReferral(false);
      }
      return tracker.getSettled()?.result ?? null;
    }

    setReferralChecking(true);
    try {
      const result = await checkReferralCodeAction(rawCode);
      if (tracker.isStale(began.requestId)) return null;
      tracker.accept(began.requestId, began.codeKey, result);
      setReferralFeedback(result);
      return result;
    } catch {
      if (tracker.isStale(began.requestId)) return null;
      const errorResult: ReferralCodeCheckResult = { status: "error" };
      tracker.accept(began.requestId, began.codeKey, errorResult);
      setReferralFeedback(errorResult);
      return errorResult;
    } finally {
      if (!tracker.isStale(began.requestId)) {
        setReferralChecking(false);
      }
    }
  }

  // Page-load check when ?ref seeded the field. Schedule outside the effect
  // body so the probe's setState is not synchronous within the effect.
  useEffect(() => {
    const seeded = initialReferralCode.trim();
    if (!seeded) return;
    const tracker = trackerRef.current;
    const timer = window.setTimeout(() => {
      void runReferralCheck(initialReferralCode);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      tracker.clearOnFieldChange();
    };
  }, [initialReferralCode]);

  function updateField<K extends keyof WizardFormState>(key: K, value: WizardFormState[K]) {
    if (key === "referralCode") {
      trackerRef.current.clearOnFieldChange();
      setReferralFeedback(null);
      setReferralChecking(false);
      setShowContinueWithoutReferral(false);
    }
    setFormState((prev) => {
      const next = { ...prev, [key]: value };
      // Standard Cleaning doesn't offer Extensive — fall back to Moderate.
      if (key === "cleaningType" && value === "standard" && next.condition === "extensive") {
        next.condition = "moderate";
      }
      return next;
    });
    if (key === "cleaningType") {
      // Changing cleaning type reconciles extras chosen earlier (e.g. the
      // Move Complete package only exists for Move-In/Move-Out).
      setWizardExtras((prev) => reconcileExtrasForCleaningType(prev, value as WizardFormState["cleaningType"]));
    }
  }

  function handleContinueFromStepOne() {
    setStep1Attempted(true);
    if (!isStepOneValid(formState.zip, formState.squareFeet)) return;
    setPhase("step2");
  }

  function handleBackToStepOne() {
    setPhase("step1");
  }

  function handleReferralBlur() {
    void runReferralCheck(formState.referralCode);
  }

  async function submitQuote(current: WizardFormState, extrasOverride?: AddOnSelection) {
    setSubmitting(true);
    setSubmitError(null);

    const extras = reconcileExtrasForCleaningType(extrasOverride ?? wizardExtras, current.cleaningType);
    const rawInput = mapWizardFormToRawInput(current, extras, undefined, layoutNote);

    try {
      const response = await submitInstantQuoteRequest(rawInput);
      if (response.success) {
        setResult(response);
        setWizardExtras(extras);
        setSubmittedExtras(extras);
        setSelection(extras);
        setRevised(null);
        setRevisedError(null);
        setEditingExtras(false);
        setPhase("result");
      } else if (response.stage === "validation") {
        setSubmitError({ stage: "validation", errors: response.errors });
      } else {
        setSubmitError({ stage: "failed", message: response.message });
      }
    } catch {
      setSubmitError({ stage: "failed", message: GENERIC_ERROR_MESSAGE });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit() {
    setStep2Attempted(true);
    if (submitting || referralChecking) return;
    if (!isStepTwoValid(formState)) return;

    const code = formState.referralCode.trim();
    if (code.length > 0) {
      const check = await runReferralCheck(code, { force: true });
      if (check?.status === "inactive") {
        setShowContinueWithoutReferral(true);
        return;
      }
      if (check === null || check.status === "error" || check.status === "rate_limited") {
        setShowContinueWithoutReferral(false);
        if (check === null) {
          setReferralFeedback({ status: "error" });
        }
        return;
      }
      setShowContinueWithoutReferral(false);
    }

    // Step 2 → Step 3: nothing is saved yet. The quote is submitted only
    // when leaving Step 3 (Get My Quote / Skip & Get My Quote).
    setSubmitError(null);
    setPhase("step3");
  }

  function handleContinueWithoutReferral() {
    trackerRef.current.clearOnFieldChange();
    setReferralFeedback(null);
    setShowContinueWithoutReferral(false);
    const cleared: WizardFormState = { ...formState, referralCode: "" };
    setFormState(cleared);
    setSubmitError(null);
    setPhase("step3");
  }

  function selectionsEqual(a: AddOnSelection, b: AddOnSelection): boolean {
    const norm = (s: AddOnSelection) =>
      JSON.stringify({
        addOnIds: [...s.addOnIds].sort(),
        specialRooms: [...(s.specialRooms ?? [])].sort(),
        movePackageLevel: s.movePackageLevel ?? "basic",
        outdoorSelection: Object.fromEntries(Object.entries(s.outdoorSelection ?? {}).filter(([, v]) => v !== undefined).sort()),
        quantifiedAddOns: [...(s.quantifiedAddOns ?? [])].sort((x, y) => x.id.localeCompare(y.id)),
      });
    return norm(a) === norm(b);
  }

  async function refreshRevisedEstimate(next: AddOnSelection, quoteId: string) {
    if (selectionsEqual(next, submittedExtras)) {
      setRevised(null);
      setRevisedError(null);
      return;
    }
    setRevisedPending(true);
    setRevisedError(null);
    try {
      const preview = await previewInstantQuoteCustomization(mapWizardFormToRawInput(formState, next), {
        quoteId,
        requireSavedQuoteContext: true,
      });
      if (preview.success && preview.estimateType === "instant_range") {
        setRevised(preview);
      } else if (preview.success) {
        setRevisedError(preview.customerMessage);
      } else if (preview.stage === "validation") {
        setRevisedError(preview.errors.join(" "));
      } else {
        setRevisedError(preview.message);
      }
    } catch {
      setRevisedError("We couldn't update your estimate right now. Please try again.");
    } finally {
      setRevisedPending(false);
    }
  }

  function handleGetQuoteFromExtras() {
    if (submitting) return;
    if (editingExtras && result?.success) {
      const next = reconcileExtrasForCleaningType(wizardExtras, formState.cleaningType);
      setWizardExtras(next);
      setSelection(next);
      setEditingExtras(false);
      setPhase("result");
      void refreshRevisedEstimate(next, result.quoteId);
      return;
    }
    void submitQuote(formState);
  }

  function handleEditExtras() {
    setWizardExtras(selection);
    setExtrasStepKey((k) => k + 1);
    setEditingExtras(true);
    setSubmitError(null);
    setPhase("step3");
  }

  function handleBackFromExtras() {
    if (editingExtras) {
      // Cancel the edit: keep the Step 4 selection as it was.
      setWizardExtras(selection);
      setEditingExtras(false);
      setPhase("result");
      return;
    }
    setPhase("step2");
  }

  function handleEditDetails() {
    setResult(null);
    setSubmitError(null);
    // Keep the extras so they are not lost when the customer edits details
    // and goes through the steps again (they are re-submitted from Step 3).
    setWizardExtras(selection);
    setPhase("step1");
  }

  if (phase === "result" && result) {
    // Always mark the link as an explicit post-estimate selection so the
    // booking page honors a revision that removed every extra.
    const selectionParams = encodeCustomizationSelectionParams(selection);
    selectionParams.set("extras", "1");
    const bookingHref =
      result.success && result.quoteId ? `/quote/${result.quoteId}/booking?${selectionParams.toString()}` : undefined;

    const shownResult =
      revised && result.estimateType === "instant_range"
        ? { ...result, ...revised, quoteId: result.quoteId }
        : result;
    const shownExtras: ExtraLine[] | undefined =
      revised ? revised.extras : result.estimateType === "instant_range" ? result.extras : undefined;

    return (
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-20 lg:px-8">
        <QuoteProgressStepper current={4} />
        <EstimateResult
          result={shownResult}
          frequency="one_time"
          moveDirection={formState.cleaningType === "move" ? formState.moveDirection : null}
          onEditDetails={handleEditDetails}
          bookingHref={bookingHref}
          layoutNote={{
            needed: extrasStepNeedsLayoutNote(formState),
            savedNote: layoutNote.trim(),
            onSaved: setLayoutNote,
            prompt: extrasStepLayoutNotePrompt(formState),
          }}
        >
          {revised && result.estimateType === "instant_range" && (
            <p className="mt-3 text-xs text-muted">
              Updated for your edited extras. You&apos;ll review and accept this revised total before booking.
            </p>
          )}
          {revisedError && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {revisedError}
            </p>
          )}
          <EstimateExtrasSummary extras={shownExtras} pending={revisedPending} onEditExtras={handleEditExtras} />
          <CustomizeSection variant="lead_source_only" formState={formState} />
        </EstimateResult>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-20 lg:px-8">
      <QuoteProgressStepper current={phase === "step1" ? 1 : phase === "step2" ? 2 : 3} />
      {phase === "step1" && (
        <StepOneCleaning
          formState={formState}
          onFieldChange={updateField}
          onContinue={handleContinueFromStepOne}
          showErrors={step1Attempted}
          nowIso={nowIso}
        />
      )}

      {phase === "step2" && (
        <div className="mx-auto max-w-2xl">
          {submitError && (
            <div role="alert" className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {submitError.stage === "failed" ? (
                <p>{submitError.message}</p>
              ) : (
                <ul className="list-inside list-disc">
                  {submitError.errors.map((error, index) => (
                    <li key={index}>{error}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <StepTwoContact
            formState={formState}
            onFieldChange={updateField}
            onBack={handleBackToStepOne}
            onSubmit={() => {
              void handleSubmit();
            }}
            submitting={submitting}
            showErrors={step2Attempted}
            referralFeedback={referralFeedback}
            referralChecking={referralChecking}
            showContinueWithoutReferral={showContinueWithoutReferral}
            onReferralBlur={handleReferralBlur}
            onContinueWithoutReferral={handleContinueWithoutReferral}
          />
        </div>
      )}

      {phase === "step3" && (
        <ExtrasStep
          key={extrasStepKey}
          formState={formState}
          selection={wizardExtras}
          onSelectionChange={setWizardExtras}
          quoteId={editingExtras && result?.success ? result.quoteId : undefined}
          editing={editingExtras}
          submitting={submitting}
          error={submitError && submitError.stage === "failed" ? submitError.message : null}
          validationErrors={submitError && submitError.stage === "validation" ? submitError.errors : undefined}
          onBack={handleBackFromExtras}
          onGetQuote={handleGetQuoteFromExtras}
          layoutNote={layoutNote}
          onLayoutNoteChange={setLayoutNote}
        />
      )}
    </div>
  );
}
