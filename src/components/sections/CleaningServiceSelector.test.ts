import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import CleaningServiceSelector from "./CleaningServiceSelector";
import { SelectionProvider } from "@/components/SelectionProvider";
import { PROPERTY_TYPES } from "@/lib/property-types";
import { SERVICES } from "@/lib/services";

describe("CleaningServiceSelector", () => {
  it("keeps the property and service tabs and the section heading, without a quote button beneath the selector", () => {
    const html = renderToStaticMarkup(
      createElement(SelectionProvider, null, createElement(CleaningServiceSelector)),
    );

    expect(html).toContain("Find the Right Cleaning Service");
    expect(html).toContain('aria-labelledby="find-service-heading"');
    for (const property of PROPERTY_TYPES) {
      expect(html).toContain(`>${property.name}</button>`);
    }
    for (const service of SERVICES) {
      expect(html).toContain(`>${service.name}</button>`);
    }

    expect(html).not.toContain("Get My Cleaning Quote");
    expect(html).not.toContain("Request a Commercial Quote");
    expect(html).not.toContain("Pricing depends on property size");
  });
});
