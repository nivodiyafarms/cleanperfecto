import { describe, expect, it } from "vitest";
import {
  formatCatalogAddOnPrice,
  formatFromAmount,
  formatSofaPublicShortLine,
  formatSofaSeatPrice,
  formatSpecialRoomHomepagePrice,
  formatWindowPanePrice,
} from "./add-on-display";
import { ADD_ON_CATALOG, QUANTIFIED_ADD_ON_CATALOG } from "./pricing/add-ons";
import { SPECIAL_ROOM_CONFIG } from "./pricing/room-adjustments";

describe("add-on-display helpers", () => {
  it("formats fixed and starting-at catalog amounts as From $N", () => {
    expect(formatFromAmount(ADD_ON_CATALOG.inside_refrigerator.amount!)).toBe("From $35");
    expect(formatFromAmount(ADD_ON_CATALOG.inside_oven.amount!)).toBe("From $30");
    expect(formatFromAmount(ADD_ON_CATALOG.refrigerator_oven_bundle.amount!)).toBe("From $55");
    expect(formatCatalogAddOnPrice(ADD_ON_CATALOG.inside_refrigerator)).toBe("From $35");
    expect(formatCatalogAddOnPrice(ADD_ON_CATALOG.inside_cabinets_drawers)).toBe("From $40");
    expect(formatCatalogAddOnPrice(ADD_ON_CATALOG.extra_pet_hair_removal)).toBe("From $20");
  });

  it("formats window panes and sofa seats from quantified catalog amounts", () => {
    expect(
      formatWindowPanePrice(QUANTIFIED_ADD_ON_CATALOG.interior_window_detailing.perUnitAmount),
    ).toBe("From $10 per pane");
    expect(
      formatWindowPanePrice(QUANTIFIED_ADD_ON_CATALOG.exterior_window_cleaning.perUnitAmount),
    ).toBe("From $10 per pane");
    expect(formatSofaSeatPrice(QUANTIFIED_ADD_ON_CATALOG.sofa_cleaning.perUnitAmount)).toBe(
      "From $19 per seat",
    );
    expect(formatSofaPublicShortLine(QUANTIFIED_ADD_ON_CATALOG.sofa_cleaning.perUnitAmount)).toBe(
      "Sofa deep cleaning — From $19 per seat",
    );
  });

  it("formats dedicated-room homepage pair with U+00B7 separators", () => {
    const standard = SPECIAL_ROOM_CONFIG.standard.game_room!;
    const deepOrMove = SPECIAL_ROOM_CONFIG.deep.game_room!;
    expect(formatSpecialRoomHomepagePrice(standard, deepOrMove)).toBe(
      "From $15 · Standard / From $20 · Deep or Move",
    );
    expect(formatSpecialRoomHomepagePrice(standard, deepOrMove)).toContain(" · ");
    expect(formatSpecialRoomHomepagePrice(standard, deepOrMove).includes("\u00B7")).toBe(true);
  });
});
