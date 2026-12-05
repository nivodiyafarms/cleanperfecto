import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AddOnsPage from "./page";
import { ADD_ON_CATALOG, QUANTIFIED_ADD_ON_CATALOG, SOFA_CLEANING_DETAIL_COPY } from "@/lib/pricing/add-ons";

describe("Add-ons page display wording", () => {
  it("uses From price labels for indoor, window, and sofa short line", () => {
    const html = renderToStaticMarkup(createElement(AddOnsPage));

    expect(html).toContain(`From $${ADD_ON_CATALOG.inside_refrigerator.amount}`);
    expect(html).toContain(`From $${ADD_ON_CATALOG.inside_oven.amount}`);
    expect(html).toContain(`From $${ADD_ON_CATALOG.refrigerator_oven_bundle.amount}`);
    expect(html).toContain(`From $${ADD_ON_CATALOG.inside_cabinets_drawers.amount}`);
    expect(html).toContain(`From $${ADD_ON_CATALOG.extra_pet_hair_removal.amount}`);
    expect(html).toContain(
      `From $${QUANTIFIED_ADD_ON_CATALOG.interior_window_detailing.perUnitAmount} per pane`,
    );
    expect(html).toContain(
      `From $${QUANTIFIED_ADD_ON_CATALOG.exterior_window_cleaning.perUnitAmount} per pane`,
    );
    expect(html).toContain(
      `Sofa deep cleaning — From $${QUANTIFIED_ADD_ON_CATALOG.sofa_cleaning.perUnitAmount} per seat`,
    );
    expect(html).toContain(SOFA_CLEANING_DETAIL_COPY);
    expect(html).not.toContain("Starting at $");
    expect(html).not.toContain("$10 each");
    expect(html).not.toContain("Sofa deep cleaning — $19 per seat");
  });
});
