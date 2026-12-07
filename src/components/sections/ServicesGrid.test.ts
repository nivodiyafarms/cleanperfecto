import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ServicesGrid from "./ServicesGrid";

const MOVE_CARD_SENTENCE =
  "Choose Basic, or upgrade to Complete with fridge, oven and cabinet interior cleaning for an additional package charge.";

describe("ServicesGrid", () => {
  it("adds the Move Basic/Complete sentence only on the move card", () => {
    const html = renderToStaticMarkup(createElement(ServicesGrid));

    expect(html).toContain("Move-In/Move-Out Cleaning");
    expect(html).toContain(MOVE_CARD_SENTENCE);
    // Must not surface the selector-only addOnsNote field.
    expect(html).not.toContain(
      "Oven, fridge and cabinet interior cleaning are available as optional extras.",
    );
    expect(html).not.toContain("View add-ons & prices");
  });
});
