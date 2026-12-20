import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import QuoteProgressStepper, { QUOTE_STEPS } from "./QuoteProgressStepper";
import ExtrasStep from "./ExtrasStep";
import EstimateExtrasSummary from "./EstimateExtrasSummary";
import CustomizeSection from "./CustomizeSection";
import { EMPTY_ADD_ON_SELECTION } from "./map-form-to-raw-input";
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

  it("Step 3 is a dedicated Optional Extras screen with Get My Quote, Skip & Get My Quote and Back", () => {
    const html = renderToStaticMarkup(
      createElement(ExtrasStep, {
        formState: DEFAULT_WIZARD_FORM_STATE,
        selection: EMPTY_ADD_ON_SELECTION,
        onSelectionChange: () => {},
        editing: false,
        submitting: false,
        onBack: () => {},
        onGetQuote: () => {},
        onSkip: () => {},
      }),
    );
    expect(html).toContain('data-testid="extras-step"');
    expect(html).toContain(">Optional Extras</h1>");
    expect(html).toContain("Pay for what you need. Select your add-ons, priced separately.");
    expect(html).toContain("Get My Quote");
    expect(html).toContain("Skip &amp; Get My Quote");
    expect(html).toContain(">Back</button>");
    expect(html).not.toContain('data-testid="wizard-optional-extras"'); // not nested/collapsed inside another step
    expect(html.split("Pay for what you need. Select your add-ons, priced separately.").length - 1).toBe(1);
    // Nothing preselected by default.
    // Only the "None" outdoor-bundle choice (meaning no bundle) is active by default.
    expect(html.match(/aria-pressed="true"/g)?.length ?? 0).toBe(1);
    expect(html).toMatch(/aria-pressed="true"[^>]*><span class="block font-medium text-foreground">None<\/span>/);
    expect(wizard).toContain("const [wizardExtras, setWizardExtras] = useState<AddOnSelection>(EMPTY_ADD_ON_SELECTION);");
  });

  it("Skip submits with no extras; editing from Step 4 re-prices without re-submitting", () => {
    const skip = wizard.slice(wizard.indexOf("function handleSkipExtras"), wizard.indexOf("function handleEditExtras"));
    expect(skip).toContain("submitQuote(formState, EMPTY_ADD_ON_SELECTION)");
    const getQuote = wizard.slice(wizard.indexOf("function handleGetQuoteFromExtras"), wizard.indexOf("function handleSkipExtras"));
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
    expect(html).toContain("Inside Refrigerator");
    expect(html).toContain("from $35.00");
    expect(html).toContain("Sofa Cleaning — 2 seats");
    expect(html).toContain("from $38.00");
    expect(html).toContain("Edit extras");
    expect(html).not.toContain("<details");
    expect(html).not.toContain('type="checkbox"');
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
    expect(html).toContain("How did you hear about us?");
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
