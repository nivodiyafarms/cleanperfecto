import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import HeroInteractive from "./HeroInteractive";
import { SelectionProvider } from "@/components/SelectionProvider";
import { PROPERTY_TYPES } from "@/lib/property-types";
import { DEFAULT_SERVICE_ID, SERVICES } from "@/lib/services";

function renderHeroInteractive() {
  return renderToStaticMarkup(createElement(SelectionProvider, null, createElement(HeroInteractive)));
}

describe("HeroInteractive", () => {
  it("renders the property and service tabs", () => {
    const html = renderHeroInteractive();

    expect(html).toContain('aria-label="Property type"');
    expect(html).toContain('aria-label="Cleaning service"');
    for (const property of PROPERTY_TYPES) {
      expect(html).toContain(`>${property.name}</button>`);
    }
    for (const service of SERVICES) {
      expect(html).toContain(`>${service.name}</button>`);
    }
  });

  it("no longer renders a quote button or the pricing note beneath the selector", () => {
    const html = renderHeroInteractive();

    expect(html).not.toContain("Get My Cleaning Quote");
    expect(html).not.toContain("Request a Commercial Quote");
    expect(html).not.toContain("Pricing depends on property size");
    expect(html).not.toContain('href="/quote"');
  });

  it("shows add-ons wording, the active service note, and the add-ons link", () => {
    const html = renderHeroInteractive();
    const defaultService = SERVICES.find((service) => service.id === DEFAULT_SERVICE_ID)!;

    expect(html).toContain("Pay for what you need. Select your add-ons, priced separately.");
    expect(html).toContain(defaultService.addOnsNote);
    expect(html).toContain("Add-on prices start from the amounts shown.");
    expect(html).toContain("View add-ons &amp; prices");
    expect(html).toContain('href="/add-ons"');
  });
});
