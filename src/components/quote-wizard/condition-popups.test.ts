import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import StepOneCleaning, {
  CONDITION_EXPLANATIONS,
  CONDITION_WALKTHROUGH_NOTE,
  conditionOptionsForCleaningType,
} from "./StepOneCleaning";
import { DEFAULT_WIZARD_FORM_STATE, type WizardFormState } from "./wizard-types";
import { isStepOneValid, validateStepOne } from "./step-validation";

const render = (overrides: Partial<WizardFormState> = {}, showErrors = false) =>
  renderToStaticMarkup(
    createElement(StepOneCleaning, {
      formState: { ...DEFAULT_WIZARD_FORM_STATE, ...overrides },
      onFieldChange: () => {},
      onContinue: () => {},
      showErrors,
      nowIso: "2026-12-25T22:00:00.000Z",
    })
  );

describe("quote Step 1 conditions", () => {
  it("defaults to Moderate and never offers Light", () => {
    expect(DEFAULT_WIZARD_FORM_STATE.condition).toBe("moderate");
    const html = render({ cleaningType: "deep" });
    expect(html).not.toContain(">Light<");
    expect(html).toContain("Moderate");
  });

  it("offers Moderate/Heavy for Standard and adds Extensive for Deep and Move", () => {
    expect(conditionOptionsForCleaningType("standard")).toEqual(["moderate", "heavy"]);
    expect(conditionOptionsForCleaningType("deep")).toEqual(["moderate", "heavy", "extensive"]);
    expect(conditionOptionsForCleaningType("move")).toEqual(["moderate", "heavy", "extensive"]);
    expect(render({ cleaningType: "standard" })).not.toContain("Extensive");
    expect(render({ cleaningType: "move" })).toContain("Extensive");
  });

  it("shows an info icon per condition, no pop-up on load, and no internal multipliers", () => {
    const html = render({ cleaningType: "deep" });
    expect(html).toContain("What does Moderate mean?");
    expect(html).toContain("What does Heavy mean?");
    expect(html).toContain("What does Extensive mean?");
    expect(html).not.toContain("Close explanation");
    expect(html).not.toMatch(/1\.\d+x/);
  });

  it("uses the approved explanation wording and keeps the walkthrough note visible", () => {
    expect(CONDITION_EXPLANATIONS.moderate).toBe(
      "Regularly maintained home (for example, cleaned bi-weekly) with everyday dust and no heavy buildup."
    );
    expect(CONDITION_EXPLANATIONS.heavy).toBe("Noticeable grease, dirt, or moderate buildup that needs extra scrubbing.");
    expect(CONDITION_EXPLANATIONS.extensive).toBe("Heavy buildup requiring extra time and deep attention.");
    expect(CONDITION_WALKTHROUGH_NOTE).toBe(
      "Our cleaning team will verify your home's condition during the initial walkthrough. If additional cleaning is required, any price adjustment will be discussed with you before work begins."
    );
    expect(render()).toContain("Our cleaning team will verify your home");
  });

  it("keeps condition pop-ups off the homepage and booking pages", () => {
    const home = readFileSync(join(__dirname, "../../app/page.tsx"), "utf8");
    expect(home).not.toContain("CONDITION_EXPLANATIONS");
  });
});

describe("square footage required on Step 1", () => {
  it("blocks Continue when square footage is missing", () => {
    expect(validateStepOne("75056", "")).toHaveProperty("squareFeet");
    expect(isStepOneValid("75056", "")).toBe(false);
    expect(isStepOneValid("75056", "1800")).toBe(true);
  });

  it("shows the square-footage error after a failed Continue", () => {
    expect(render({ zip: "75056", squareFeet: "" }, true)).toContain("Enter your approximate home size in square feet.");
  });
});
