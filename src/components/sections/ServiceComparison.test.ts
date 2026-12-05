import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ServiceComparison from "./ServiceComparison";

describe("ServiceComparison", () => {
  it("adds a View add-ons & prices link at the bottom of both Standard and Deep cards", () => {
    const html = renderToStaticMarkup(createElement(ServiceComparison));

    expect(html).toContain("Standard vs. Deep Cleaning");
    expect(html).toContain("Additional Interior Window Detailing — Available by quote");
    expect(html).toContain("Additional window detailing is available by quote.");

    const standardStart = html.indexOf(">Standard Cleaning<");
    const deepStart = html.indexOf(">Deep Cleaning<");
    expect(standardStart).toBeGreaterThan(-1);
    expect(deepStart).toBeGreaterThan(standardStart);

    const standardCard = html.slice(standardStart, deepStart);
    const deepCard = html.slice(deepStart);

    expect(standardCard).toContain("View add-ons &amp; prices");
    expect(standardCard).toContain('href="/add-ons"');
    expect(deepCard).toContain("View add-ons &amp; prices");
    expect(deepCard).toContain('href="/add-ons"');
  });
});
