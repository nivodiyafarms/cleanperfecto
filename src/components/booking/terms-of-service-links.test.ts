import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AgreedQuoteAcceptanceClient from "./AgreedQuoteAcceptanceClient";
import { RequiredConsentCheckbox } from "./BookingPaymentClient";

const TERMS_LINK_PATTERN = /<a [^>]*href="\/terms"[^>]*>Terms of Service<\/a>/;

function linkTagFor(html: string): string {
  const match = html.match(/<a [^>]*>Terms of Service<\/a>/);
  expect(match, "Terms of Service link should render").not.toBeNull();
  return match![0];
}

describe("Terms of Service links beside View Terms & Consent", () => {
  it("renders a new-tab /terms link next to the View Terms & Consent button in the shared booking consent checkbox", () => {
    const html = renderToStaticMarkup(
      createElement(RequiredConsentCheckbox, {
        id: "consent",
        checked: false,
        onChange: () => {},
        onViewTerms: () => {},
        showValidationError: false,
      })
    );

    expect(html).toContain("View Terms &amp; Consent");
    expect(html).toMatch(TERMS_LINK_PATTERN);
    const tag = linkTagFor(html);
    expect(tag).toContain('target="_blank"');
    expect(tag).toContain('rel="noopener noreferrer"');
    // The consent checkbox itself stays unchecked and unchanged.
    expect(html).toContain('type="checkbox"');
    expect(html).not.toContain("checked");
  });

  it("renders a new-tab /terms link beside View Terms & Consent in the agreed-quote acceptance consent area", () => {
    const html = renderToStaticMarkup(
      createElement(AgreedQuoteAcceptanceClient, {
        invitationId: "inv_test",
        calculationInput: { isPrepaidPackage: false } as never,
        calculationResult: { calculatedTotal: 150, manualQuoteAddOns: [] } as never,
        cleaningType: "standard",
        agreedRequestedDate: "2026-12-20",
        agreedRequestedStartTime: "09:00",
        activeConsentVersion: null,
      })
    );

    expect(html).toContain("View Terms &amp; Consent");
    expect(html).toMatch(TERMS_LINK_PATTERN);
    const tag = linkTagFor(html);
    expect(tag).toContain('target="_blank"');
    expect(tag).toContain('rel="noopener noreferrer"');
  });
});
