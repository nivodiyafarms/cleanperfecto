import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LAYOUT_NOTE_PROMPT, needsLayoutNote } from "@/lib/pricing/layout-note";
import ExtrasStep, { extrasStepNeedsLayoutNote } from "./ExtrasStep";
import EstimateResult from "./EstimateResult";
import { mapWizardFormToRawInput } from "./map-form-to-raw-input";
import { DEFAULT_WIZARD_FORM_STATE, type WizardFormState } from "./wizard-types";

function formState(overrides: Partial<WizardFormState> = {}): WizardFormState {
  return { ...DEFAULT_WIZARD_FORM_STATE, ...overrides };
}

const renderExtras = (form: WizardFormState, editing = false) =>
  renderToStaticMarkup(
    createElement(ExtrasStep, {
      formState: form,
      selection: { addOnIds: [] },
      onSelectionChange: () => {},
      editing,
      submitting: false,
      onBack: () => {},
      onGetQuote: () => {},
      layoutNote: "",
      onLayoutNoteChange: () => {},
    })
  );

describe("layout-note guardrail detection", () => {
  it("flags bathrooms above max(1.5, bedrooms + 1)", () => {
    expect(needsLayoutNote({ bedrooms: 1, fullBathrooms: 2, halfBathrooms: 0, squareFeet: 900 })).toBe(false);
    expect(needsLayoutNote({ bedrooms: 1, fullBathrooms: 2, halfBathrooms: 1, squareFeet: 900 })).toBe(true);
    expect(needsLayoutNote({ bedrooms: 2, fullBathrooms: 3, halfBathrooms: 1, squareFeet: 1500 })).toBe(true);
    expect(needsLayoutNote({ bedrooms: 0, fullBathrooms: 2, halfBathrooms: 0, squareFeet: 700 })).toBe(true);
  });

  it("flags square footage above the bedroom count's auto-quote cap", () => {
    expect(needsLayoutNote({ bedrooms: 1, fullBathrooms: 1, halfBathrooms: 0, squareFeet: 1500 })).toBe(false);
    expect(needsLayoutNote({ bedrooms: 1, fullBathrooms: 1, halfBathrooms: 0, squareFeet: 1525 })).toBe(true);
    expect(needsLayoutNote({ bedrooms: 3, fullBathrooms: 2, halfBathrooms: 0, squareFeet: 3500 })).toBe(false);
    expect(needsLayoutNote({ bedrooms: 4, fullBathrooms: 3, halfBathrooms: 1, squareFeet: 2900 })).toBe(false);
  });

  it("reads the wizard's square-footage text field", () => {
    expect(extrasStepNeedsLayoutNote(formState({ bedrooms: 2, fullBathrooms: 2, squareFeet: "2600" }))).toBe(true);
    expect(extrasStepNeedsLayoutNote(formState({ bedrooms: 2, fullBathrooms: 2, squareFeet: "1200" }))).toBe(false);
  });
});

describe("layout-note prompt UI", () => {
  it("asks for a short layout note on Step 3 when the layout is unusual", () => {
    const html = renderExtras(formState({ bedrooms: 2, fullBathrooms: 3, halfBathrooms: 1, squareFeet: "1500" }));
    expect(html).toContain('data-testid="layout-note-prompt"');
    expect(html).toContain("please add a short note about your layout");
    expect(LAYOUT_NOTE_PROMPT).toContain("needs a quick custom quote");
  });

  it("does not show the layout-note prompt for a normal home, or while editing extras", () => {
    expect(renderExtras(formState({ bedrooms: 3, fullBathrooms: 2, squareFeet: "1800" }))).not.toContain(
      'data-testid="layout-note-prompt"'
    );
    expect(
      renderExtras(formState({ bedrooms: 2, fullBathrooms: 3, halfBathrooms: 1, squareFeet: "1500" }), true)
    ).not.toContain('data-testid="layout-note-prompt"');
  });

  it("shows the prompt on the manual-review view, and confirms a note already saved", () => {
    const manual = {
      success: true as const,
      quoteId: "11111111-1111-4111-8111-111111111111",
      estimateType: "manual_review" as const,
      manualReviewRequired: true as const,
      reasonCode: "custom_quote_required" as const,
      customerMessage: "We'll follow up with a custom quote.",
    };
    const ask = renderToStaticMarkup(
      createElement(EstimateResult, {
        result: manual,
        frequency: "one_time",
        onEditDetails: () => {},
        layoutNote: { needed: true, savedNote: "", onSaved: () => {} },
      })
    );
    expect(ask).toContain('data-testid="layout-note-prompt"');
    expect(ask).toContain('data-testid="layout-note-save"');

    const saved = renderToStaticMarkup(
      createElement(EstimateResult, {
        result: manual,
        frequency: "one_time",
        onEditDetails: () => {},
        layoutNote: { needed: true, savedNote: "Powder room plus a finished basement.", onSaved: () => {} },
      })
    );
    expect(saved).toContain('data-testid="layout-note-saved"');
    expect(saved).toContain("Powder room plus a finished basement.");

    const other = renderToStaticMarkup(
      createElement(EstimateResult, {
        result: manual,
        frequency: "one_time",
        onEditDetails: () => {},
        layoutNote: { needed: false, savedNote: "", onSaved: () => {} },
      })
    );
    expect(other).not.toContain('data-testid="layout-note-prompt"');
  });
});

describe("layout note saved with the quote request", () => {
  it("sends the trimmed layout note as message (quote_requests.message)", () => {
    const input = mapWizardFormToRawInput(formState({ zip: "75056" }), undefined, undefined, "  Two half baths upstairs  ");
    expect(input.message).toBe("Two half baths upstairs");
    expect(mapWizardFormToRawInput(formState({ zip: "75056" })).message).toBeUndefined();
    expect(mapWizardFormToRawInput(formState({ zip: "75056" }), undefined, undefined, "   ").message).toBeUndefined();
  });
});
