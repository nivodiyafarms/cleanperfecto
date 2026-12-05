import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import CustomizeSection from "./CustomizeSection";
import { DEFAULT_WIZARD_FORM_STATE } from "./wizard-types";
import { ADD_ON_CATALOG, QUANTIFIED_ADD_ON_CATALOG } from "@/lib/pricing/add-ons";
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
