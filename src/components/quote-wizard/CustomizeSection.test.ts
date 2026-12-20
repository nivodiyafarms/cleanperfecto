import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import CustomizeSection from "./CustomizeSection";
import { DEFAULT_WIZARD_FORM_STATE } from "./wizard-types";
import { ADD_ON_CATALOG, QUANTIFIED_ADD_ON_CATALOG, SOFA_CLEANING_STEPPER_LABEL } from "@/lib/pricing/add-ons";
import { SPECIAL_ROOM_CONFIG } from "@/lib/pricing/room-adjustments";

describe("CustomizeSection Optional Extras wording", () => {
  it("shows the approved intro lines and From price labels", () => {
    const html = renderToStaticMarkup(
      createElement(CustomizeSection, { formState: DEFAULT_WIZARD_FORM_STATE }),
    );

    expect(html).toContain("Optional Extras");
    expect(html).toContain("Pay for what you need. Select your add-ons, priced separately.");
    expect(html).toContain("Prices start from the amounts shown.");
    expect(html).not.toContain("Add any extra services you need. All selections are optional.");

    expect(html).toContain(`From $${ADD_ON_CATALOG.inside_refrigerator.amount}`);
    expect(html).toContain(`From $${ADD_ON_CATALOG.inside_cabinets_drawers.amount}`);
    expect(html).toContain(
      `From $${QUANTIFIED_ADD_ON_CATALOG.interior_window_detailing.perUnitAmount} per pane`,
    );
    expect(html).toContain(
      `From $${QUANTIFIED_ADD_ON_CATALOG.sofa_cleaning.perUnitAmount} per seat`,
    );
    expect(html).toContain(`From $${SPECIAL_ROOM_CONFIG.standard.game_room}`);
    expect(html).not.toContain("Starting at $");
    expect(html).not.toContain("$10 each");
    expect(html).not.toContain("$19 each");
  });
});

describe("quote wizard optional extras (pre-submission)", () => {
  it("renders a collapsible Optional Extras section with every extras control", () => {
    const html = renderToStaticMarkup(
      createElement(CustomizeSection, { formState: DEFAULT_WIZARD_FORM_STATE, variant: "wizard" }),
    );
    expect(html).toContain("<details");
    expect(html).toContain('data-testid="wizard-optional-extras"');
    expect(html).toContain("Optional Extras");
    expect(html).toContain("Game Room");
    expect(html).toContain("Media / Theater Room");
    expect(html).toContain(SOFA_CLEANING_STEPPER_LABEL.replace(/&/g, "&amp;"));
    expect(html).toContain("Outdoor add-ons");
    // No lead-source / notes block before submission, and nothing required.
    expect(html).not.toContain("How did you hear about us?");
    expect(html).not.toContain(' required=""');
  });

  it("post-estimate section prefills the wizard's original extras", () => {
    const html = renderToStaticMarkup(
      createElement(CustomizeSection, {
        formState: DEFAULT_WIZARD_FORM_STATE,
        quoteId: "q1",
        initialSelection: {
          addOnIds: ["inside_oven"],
          specialRooms: ["game_room"],
          quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 2 }],
        },
      }),
    );
    // Selected chips are pressed; the sofa stepper shows 2.
    expect(html).toMatch(/aria-pressed="true"[^>]*>\s*<span[^>]*>Oven Interior/);
    expect(html).toMatch(/aria-pressed="true"[^>]*>\s*<span[^>]*>Game Room/);
    expect(html).toMatch(/>2<\/span>/);
  });
});
