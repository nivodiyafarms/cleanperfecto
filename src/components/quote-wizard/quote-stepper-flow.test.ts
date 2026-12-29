import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import QuoteProgressStepper, { QUOTE_STEPS } from "./QuoteProgressStepper";
import ExtrasStep, { extrasStepPrimaryLabel } from "./ExtrasStep";
import EstimateExtrasSummary from "./EstimateExtrasSummary";
import EstimateResult from "./EstimateResult";
import CustomizeSection from "./CustomizeSection";
import { EMPTY_ADD_ON_SELECTION, type AddOnSelection } from "./map-form-to-raw-input";
import { DEFAULT_WIZARD_FORM_STATE } from "./wizard-types";

const read = (relative: string) => readFileSync(join(__dirname, relative), "utf8");

function stepStates(html: string): string[] {
  return [...html.matchAll(/data-step="(\d)" data-state="(\w+)"/g)].map((m) => `${m[1]}:${m[2]}`);
}

describe("4-step quote progress stepper", () => {
  it("uses the four concise step titles", () => {
    expect(QUOTE_STEPS.map((s) => s.title)).toEqual(["Home Details", "Contact Info", "Optional Extras", "Estimate & Book"]);
  });

  it("marks completed, current and pending steps correctly on every step", () => {
    expect(stepStates(renderToStaticMarkup(createElement(QuoteProgressStepper, { current: 1 })))).toEqual([
      "1:current", "2:pending", "3:pending", "4:pending",
    ]);
    expect(stepStates(renderToStaticMarkup(createElement(QuoteProgressStepper, { current: 2 })))).toEqual([
      "1:completed", "2:current", "3:pending", "4:pending",
    ]);
    expect(stepStates(renderToStaticMarkup(createElement(QuoteProgressStepper, { current: 3 })))).toEqual([
      "1:completed", "2:completed", "3:current", "4:pending",
    ]);
    expect(stepStates(renderToStaticMarkup(createElement(QuoteProgressStepper, { current: 4 })))).toEqual([
      "1:completed", "2:completed", "3:completed", "4:current",
    ]);
  });

  it("renders status labels, step numbers, checks and the active ring in brand colors", () => {
    const html = renderToStaticMarkup(createElement(QuoteProgressStepper, { current: 2 }));
    expect(html).toContain("Completed");
    expect(html).toContain("In Progress");
    expect(html).toContain("Pending");
    for (const n of [1, 2, 3, 4]) expect(html).toContain(`Step ${n}`);
    expect(html).toContain("bg-primary text-white"); // completed circle
    expect(html).toContain("ring-4 ring-primary/20"); // current outer ring
    expect(html).toContain("bg-border/70"); // pending circle
    expect(html).toContain("from-primary from-50%"); // half-filled connector leaving current step
    expect(html).toContain('aria-current="step"');
  });

  it("is shown by the wizard on steps 1-4 and on the booking page", () => {
    const wizard = read("QuoteWizard.tsx");
    expect(wizard).toContain('<QuoteProgressStepper current={phase === "step1" ? 1 : phase === "step2" ? 2 : 3} />');
    expect(wizard).toMatch(/<QuoteProgressStepper current=\{4\} \/>/);
    expect(read("../../app/quote/[quoteId]/booking/page.tsx")).toContain("<QuoteProgressStepper current={4} />");
  });
});

describe("3-step wizard → Step 4 flow", () => {
  const wizard = read("QuoteWizard.tsx");
  const stepTwo = read("StepTwoContact.tsx");

  it("Step 2 button is Continue and moves to Step 3 without submitting", () => {
    expect(stepTwo).toContain('"Continue"');
    expect(stepTwo).not.toContain("Get My Personalized Estimate");
    expect(wizard).not.toContain("extrasSlot=");
    const submitHandler = wizard.slice(wizard.indexOf("async function handleSubmit"), wizard.indexOf("function handleContinueWithoutReferral"));
    expect(submitHandler).toContain('setPhase("step3")');
    expect(submitHandler).not.toContain("submitQuote(");
    const withoutReferral = wizard.slice(wizard.indexOf("function handleContinueWithoutReferral"), wizard.indexOf("function selectionsEqual"));
    expect(withoutReferral).toContain('setPhase("step3")');
    expect(withoutReferral).not.toContain("submitQuote(");
  });

  const renderStep3 = (selection: AddOnSelection, editing = false) =>
    renderToStaticMarkup(
      createElement(ExtrasStep, {
        formState: DEFAULT_WIZARD_FORM_STATE,
        selection,
        onSelectionChange: () => {},
        editing,
        submitting: false,
        onBack: () => {},
        onGetQuote: () => {},
      }),
    );
  /** Text of the Step 3 action-bar buttons, in DOM order. */
  const actionButtons = (html: string) => {
    const bar = html.slice(html.lastIndexOf("flex-col-reverse"));
    return [...bar.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
  };

  it("Step 3 is a dedicated Optional Extras screen with a Step 2-style action bar (Back + one primary button)", () => {
    const html = renderStep3(EMPTY_ADD_ON_SELECTION);
    expect(html).toContain('data-testid="extras-step"');
    expect(html).toContain(">Optional Extras</h1>");
    expect(html).toContain("Pay for what you need. Select your add-ons, priced separately.");
    expect(actionButtons(html)).toEqual(["Back", "Skip &amp; Get My Quote"]);
    expect(html.match(/data-testid="extras-step-primary"/g)?.length).toBe(1);
    expect(html).not.toContain("border-2 border-secondary"); // no second outlined Skip button
    expect(html).not.toContain('data-testid="wizard-optional-extras"'); // not nested/collapsed inside another step
    expect(html.split("Pay for what you need. Select your add-ons, priced separately.").length - 1).toBe(1);
    // Nothing preselected by default.
    // Only the "None" outdoor-bundle choice (meaning no bundle) is active by default.
    expect(html.match(/aria-pressed="true"/g)?.length ?? 0).toBe(1);
    expect(html).toMatch(/aria-pressed="true"[^>]*><span class="block font-medium text-foreground">None<\/span>/);
    expect(wizard).toContain("const [wizardExtras, setWizardExtras] = useState<AddOnSelection>(EMPTY_ADD_ON_SELECTION);");
  });

  it("Step 3 primary button reads Skip & Get My Quote with 0 extras and Get My Quote once any extra is selected", () => {
    const none: AddOnSelection = { addOnIds: [], specialRooms: [], outdoorSelection: { porchSqFt: undefined }, quantifiedAddOns: [] };
    expect(actionButtons(renderStep3(none))).toEqual(["Back", "Skip &amp; Get My Quote"]);
    expect(extrasStepPrimaryLabel(none, false)).toBe("Skip & Get My Quote");

    const cases: AddOnSelection[] = [
      { addOnIds: ["inside_refrigerator" as AddOnSelection["addOnIds"][number]] },
      { addOnIds: [], specialRooms: ["game_room" as NonNullable<AddOnSelection["specialRooms"]>[number]] },
      { addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning" as NonNullable<AddOnSelection["quantifiedAddOns"]>[number]["id"], quantity: 2 }] },
      { addOnIds: [], quantifiedAddOns: [{ id: "interior_window_detailing" as NonNullable<AddOnSelection["quantifiedAddOns"]>[number]["id"], quantity: 3 }] },
      { addOnIds: [], outdoorSelection: { trio: "medium" as NonNullable<AddOnSelection["outdoorSelection"]>["trio"] } },
      { addOnIds: [], outdoorSelection: { oilDegreaseAffectedBays: 1 } },
      { addOnIds: [], outdoorSelection: { algaeMildewTreatmentSize: "small" as NonNullable<AddOnSelection["outdoorSelection"]>["algaeMildewTreatmentSize"] } },
      { addOnIds: [], movePackageLevel: "complete" },
    ];
    for (const selection of cases) {
      expect(actionButtons(renderStep3(selection))).toEqual(["Back", "Get My Quote"]);
    }

    // Unselecting everything switches the label back.
    expect(extrasStepPrimaryLabel({ addOnIds: ["inside_refrigerator" as AddOnSelection["addOnIds"][number]] }, false)).toBe("Get My Quote");
    expect(extrasStepPrimaryLabel({ addOnIds: [] }, false)).toBe("Skip & Get My Quote");
    expect(actionButtons(renderStep3({ addOnIds: [], quantifiedAddOns: [] }))).toEqual(["Back", "Skip &amp; Get My Quote"]);
  });

  it("Step 3 while editing from Step 4 keeps Update My Quote beside Back, whatever is selected", () => {
    expect(actionButtons(renderStep3(EMPTY_ADD_ON_SELECTION, true))).toEqual(["Back", "Update My Quote"]);
    expect(actionButtons(renderStep3({ addOnIds: ["inside_refrigerator" as AddOnSelection["addOnIds"][number]] }, true))).toEqual([
      "Back",
      "Update My Quote",
    ]);
  });

  it("Step 3 primary submits the current selection (empty = no extras); editing from Step 4 re-prices without re-submitting", () => {
    expect(wizard).not.toContain("handleSkipExtras");
    const getQuote = wizard.slice(wizard.indexOf("function handleGetQuoteFromExtras"), wizard.indexOf("function handleEditExtras"));
    expect(getQuote).toContain("void submitQuote(formState);");
    expect(getQuote).toContain("refreshRevisedEstimate(next, result.quoteId)");
    expect(getQuote).not.toContain("submitInstantQuoteRequest");
    expect(wizard).toContain("requireSavedQuoteContext: true");
    // Edit extras opens Step 3 with the current Step 4 selection preserved.
    const edit = wizard.slice(wizard.indexOf("function handleEditExtras"), wizard.indexOf("function handleBackFromExtras"));
    expect(edit).toContain("setWizardExtras(selection)");
    expect(edit).toContain('setPhase("step3")');
  });

  it("Step 4 shows the extras summary instead of the repeated extras picker", () => {
    expect(wizard).toContain("<EstimateExtrasSummary");
    expect(wizard).not.toContain('variant="wizard"');
    expect(wizard).not.toContain('variant="post_estimate"');
  });

  it("Step 4 summary lists selected extras with prices and offers Edit extras", () => {
    const html = renderToStaticMarkup(
      createElement(EstimateExtrasSummary, {
        extras: [
          { kind: "add_on", label: "Inside Refrigerator", quantityLabel: null, amount: 35, startingAt: true, customQuote: false },
          { kind: "quantified", label: "Sofa Cleaning", quantityLabel: "2 seats", amount: 38, startingAt: true, customQuote: false },
        ],
        onEditExtras: () => {},
      }),
    );
    expect(html).toContain("Included in your price");
    expect(html).toContain("Inside Refrigerator (from $35.00)");
    expect(html).toContain("Sofa Cleaning — 2 seats (from $38.00)");
    expect(html).toContain("All items listed above are already included in your total.");
    expect(html).toContain("Edit extras");
    expect(html).not.toContain("<details");
    expect(html).not.toContain('type="checkbox"');
  });

  it("screen-reader text matches customer-visible wording and does not expose admin dollar formats", () => {
    const html = renderToStaticMarkup(
      createElement(EstimateExtrasSummary, {
        extras: [
          {
            kind: "add_on",
            label: "Oven Interior",
            quantityLabel: null,
            amount: 30,
            startingAt: false,
            customQuote: false,
          },
        ],
        onEditExtras: () => {},
      }),
    );
    expect(html).toContain("Oven Interior ($30.00)");
    expect(html).not.toContain("Complete Move-In/Move-Out package");
    const srOnly = html.match(/<span class="sr-only">([\s\S]*?)<\/span>/)?.[1] ?? "";
    expect(srOnly).toContain("Included in your price");
    expect(srOnly).toContain("Oven Interior ($30.00)");
    expect(srOnly).toContain("All items listed above are already included in your total.");
    expect(srOnly).not.toMatch(/Oven Interior — \$/);
  });

  it("manual-review estimate shows the selected Move Complete service level", () => {
    const html = renderToStaticMarkup(
      createElement(EstimateResult, {
        result: {
          success: true,
          quoteId: "quote-manual-1",
          estimateType: "manual_review",
          manualReviewRequired: true,
          reasonCode: "custom_quote_required",
          customerMessage: "We received your request and will contact you to confirm the details and pricing.",
          movePackageLevel: "complete",
        },
        frequency: "one_time",
        moveDirection: "move_out",
        onEditDetails: () => {},
      }),
    );
    expect(html).toContain("Move-Out Cleaning — Complete");
    expect(html).toContain("Your request is received");
    expect(html.match(/Complete/g)?.length).toBeGreaterThanOrEqual(1);
  });

  it("manual-review / no displayed total uses Requested add-ons and does not claim extras are included", () => {
    const html = renderToStaticMarkup(
      createElement(EstimateExtrasSummary, {
        hasDisplayedTotal: false,
        extras: [
          {
            kind: "add_on",
            label: "Oven Interior",
            quantityLabel: null,
            amount: 30,
            startingAt: false,
            customQuote: false,
          },
          {
            kind: "add_on",
            label: "Carpet Shampooing",
            quantityLabel: null,
            amount: null,
            startingAt: false,
            customQuote: true,
          },
        ],
        onEditExtras: () => {},
      }),
    );
    expect(html).toContain("Requested add-ons");
    expect(html).not.toContain("Included in your price");
    expect(html).not.toContain("All items listed above are already included in your total.");
    expect(html).toContain("Oven Interior ($30.00)");
    expect(html).toContain("Additional services requiring a separate quote");
    expect(html).toContain("Carpet Shampooing — custom quote");
    const srOnly = html.match(/<span class="sr-only">([\s\S]*?)<\/span>/)?.[1] ?? "";
    expect(srOnly).toContain("Requested add-ons");
    expect(srOnly).not.toContain("Included in your price");
    expect(srOnly).not.toContain("already included in your total");
  });

  it("Step 4 summary shows a neat note when no extras were selected", () => {
    const html = renderToStaticMarkup(createElement(EstimateExtrasSummary, { extras: [], onEditExtras: () => {} }));
    expect(html).toContain("No optional extras selected.");
    expect(html).toContain("Edit extras");
  });

  it("lead-source-only variant renders no extras controls", () => {
    const html = renderToStaticMarkup(
      createElement(CustomizeSection, { formState: DEFAULT_WIZARD_FORM_STATE, variant: "lead_source_only" }),
    );
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain("How did you hear about us?");
    expect(html).toContain("Anything else we should know?");
  });

  it("extras-step variant renders the extras controls expanded", () => {
    const html = renderToStaticMarkup(
      createElement(CustomizeSection, { formState: DEFAULT_WIZARD_FORM_STATE, variant: "extras_step", initialSelection: EMPTY_ADD_ON_SELECTION }),
    );
    expect(html).toContain('aria-pressed="false"');
    expect(html.match(/aria-pressed="true"/g)?.length ?? 0).toBe(1); // the "None" outdoor bundle choice
    expect(html).not.toContain('data-testid="wizard-optional-extras"');
  });
});
