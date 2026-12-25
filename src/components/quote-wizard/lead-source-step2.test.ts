import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import StepTwoContact from "./StepTwoContact";
import CustomizeSection from "./CustomizeSection";
import { LEAD_SOURCE_OPTIONS } from "./lead-source-options";
import { isStepTwoValid, validateStepTwo } from "./step-validation";
import { mapWizardFormToRawInput } from "./map-form-to-raw-input";
import { DEFAULT_WIZARD_FORM_STATE, type WizardFormState } from "./wizard-types";
import { validateInstantQuoteInput } from "@/lib/instant-quote/validate-input";

const read = (relative: string) => readFileSync(join(__dirname, relative), "utf8");

const filled: WizardFormState = {
  ...DEFAULT_WIZARD_FORM_STATE,
  zip: "75056",
  firstName: "Jane",
  phone: "469-555-0100",
  email: "jane@example.com",
  addressLine1: "123 Main St",
  city: "Frisco",
};

const renderStep2 = (formState: WizardFormState, showErrors = false) =>
  renderToStaticMarkup(
    createElement(StepTwoContact, {
      formState,
      onFieldChange: () => {},
      onBack: () => {},
      onSubmit: () => {},
      submitting: false,
      showErrors,
      referralFeedback: null,
      referralChecking: false,
      showContinueWithoutReferral: false,
      onReferralBlur: () => {},
      onContinueWithoutReferral: () => {},
    }),
  );

const leadSourceSelect = (html: string) => {
  const start = html.indexOf('<select id="wizard-lead-source"');
  expect(start).toBeGreaterThan(-1);
  return html.slice(start, html.indexOf("</select>", start));
};

describe("How did you hear about us? on Step 2 (Contact Info)", () => {
  it("renders the required dropdown with no preselected value", () => {
    const html = renderStep2(filled);
    expect(html).toContain("How did you hear about us?");
    const select = leadSourceSelect(html);
    expect(select).toContain('<option value="" selected="">Select an option...</option>');
    expect(select).not.toContain("Select one (optional)");
    // React marks the matching option as selected; the empty placeholder must be the selected one.
    const selected = [...select.matchAll(/<option value="([^"]*)"[^>]*selected/g)].map((m) => m[1]);
    const selectedAlt = [...select.matchAll(/<option[^>]*selected[^>]*value="([^"]*)"/g)].map((m) => m[1]);
    expect([...selected, ...selectedAlt].every((v) => v === "")).toBe(true);
    expect(select).not.toMatch(/<option value="other"[^>]*selected/);
    expect(DEFAULT_WIZARD_FORM_STATE.leadSource).toBe("");
  });

  it("offers exactly the same options CustomizeSection used", () => {
    const select = leadSourceSelect(renderStep2(filled));
    const options = [...select.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
    expect(options).toEqual(["google", "facebook_instagram", "referral", "apartment_flyer_business_card", "returning_customer", "other"]);
    for (const label of ["Google", "Facebook / Instagram", "Friend / Referral", "Apartment / Flyer / Business Card", "Returning Customer", "Other"]) {
      expect(select).toContain(`>${label}</option>`);
    }
    expect(LEAD_SOURCE_OPTIONS).toHaveLength(6);
  });

  it("blocks Continue when unselected and shows the inline error in Step 2's style", () => {
    expect(isStepTwoValid(filled)).toBe(false);
    const html = renderStep2(filled, true);
    expect(html).toContain('<p id="wizard-lead-source-error" class="mt-1.5 text-sm text-red-600">Please tell us how you heard about us.</p>');
    expect(leadSourceSelect(html)).toContain('aria-invalid="true"');
    const wizard = read("QuoteWizard.tsx");
    const submitHandler = wizard.slice(wizard.indexOf("async function handleSubmit"), wizard.indexOf("function handleContinueWithoutReferral"));
    expect(submitHandler).toContain("if (!isStepTwoValid(formState)) return;");
    expect(submitHandler.indexOf("if (!isStepTwoValid(formState)) return;")).toBeLessThan(submitHandler.indexOf('setPhase("step3")'));
  });

  it("allows Continue once an option is selected", () => {
    const chosen = { ...filled, leadSource: "referral" as const };
    expect(validateStepTwo(chosen)).toEqual({});
    expect(isStepTwoValid(chosen)).toBe(true);
    const html = renderStep2(chosen, true);
    expect(html).not.toContain("Please tell us how you heard about us.");
    expect(leadSourceSelect(html)).toMatch(/<option value="referral"[^>]*selected/);
  });

  it("preserves the selection on Back / Edit details (stored in the wizard form state)", () => {
    const wizard = read("QuoteWizard.tsx");
    // Nothing resets leadSource when navigating between steps.
    expect(wizard).not.toMatch(/leadSource:\s*""/);
    expect(wizard).not.toContain("setFormState(DEFAULT_WIZARD_FORM_STATE");
    const back = wizard.slice(wizard.indexOf("function handleBackToStepOne"), wizard.indexOf("function handleReferralBlur"));
    expect(back).not.toContain("setFormState");
    // Rendering Step 2 again with the stored state shows the saved choice.
    expect(leadSourceSelect(renderStep2({ ...filled, leadSource: "facebook_instagram" }))).toMatch(
      /<option value="facebook_instagram"[^>]*selected/,
    );
  });

  it("submits the Step 2 answer with the quote and saves it to quote_requests.lead_source", () => {
    const raw = mapWizardFormToRawInput({ ...filled, leadSource: "apartment_flyer_business_card" });
    expect(raw.leadSource).toBe("apartment_flyer_business_card");
    expect(mapWizardFormToRawInput(filled).leadSource).toBeUndefined();

    const validation = validateInstantQuoteInput(raw);
    expect(validation.valid).toBe(true);
    if (!validation.valid) return;
    expect(validation.value.leadSource).toBe("apartment_flyer_business_card");
    // The insert row maps the validated answer straight into the existing column.
    expect(read("../../lib/instant-quote/build-quote-request-row.ts")).toContain("lead_source: validated.leadSource,");

    const wizard = read("QuoteWizard.tsx");
    expect(wizard).toContain("const rawInput = mapWizardFormToRawInput(current, extras, undefined, layoutNote);");
  });

  it("Step 4 no longer asks How did you hear about us? but keeps the optional notes", () => {
    for (const variant of ["lead_source_only", "post_estimate"] as const) {
      const html = renderToStaticMarkup(createElement(CustomizeSection, { formState: filled, variant }));
      expect(html).not.toContain("How did you hear about us?");
      expect(html).not.toContain('id="wizard-lead-source"');
      expect(html).toContain("Anything else we should know?");
    }
    const step3 = renderToStaticMarkup(createElement(CustomizeSection, { formState: filled, variant: "extras_step" }));
    expect(step3).not.toContain("How did you hear about us?");
  });
});
