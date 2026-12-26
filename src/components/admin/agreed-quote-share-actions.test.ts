import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/admin/actions/agreed-quote-actions", () => ({
  sendAgreedQuoteEmailAction: async () => ({ ok: true }),
  reviseAgreedQuotePriceAction: async () => ({ ok: true }),
  getAgreedQuoteAcceptanceLinkAction: async () => ({ ok: true, url: "https://example.test/link" }),
}));

import AgreedQuoteShareActions from "./AgreedQuoteShareActions";
import AgreedQuoteEditPriceForm from "./AgreedQuoteEditPriceForm";
import AgreedQuoteAddOnsPicker from "./AgreedQuoteAddOnsPicker";
import { buildAgreedQuoteInvitationEmail } from "@/lib/instant-quote/build-agreed-quote-invitation-email";

describe("Share agreed quote actions", () => {
  it("shows Send Email, Send SMS (inactive), and Copy Link for an active invitation", () => {
    const html = renderToStaticMarkup(createElement(AgreedQuoteShareActions, { invitationId: "inv-1", active: true, smsConfigured: false }));
    expect(html).toContain("Share agreed quote");
    expect(html).toContain("Send Email");
    expect(html).toContain("Send SMS");
    expect(html).toContain("Copy Link");
    expect(html).toContain("Twilio SMS not configured yet.");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Send SMS<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Send Email<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Copy Link<\/button>/);
  });

  it("disables Send Email and Copy Link for inactive invitations", () => {
    const html = renderToStaticMarkup(
      createElement(AgreedQuoteShareActions, { invitationId: "inv-1", active: false, smsConfigured: false, inactiveReason: "This offer was replaced by a revision — share the latest revision instead." })
    );
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Send Email<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Copy Link<\/button>/);
    expect(html).toContain("share the latest revision instead");
  });
});

describe("Edit Price form and add-ons picker", () => {
  it("starts as an Edit Price button", () => {
    const html = renderToStaticMarkup(createElement(AgreedQuoteEditPriceForm, { invitationId: "inv-1", currentTotal: 300, defaultBasePrice: 300 }));
    expect(html).toContain("Edit Price");
    expect(html).not.toContain("Create Revised Quote");
  });

  it("offers the visit-review add-ons plus custom Other add-ons", () => {
    const html = renderToStaticMarkup(createElement(AgreedQuoteAddOnsPicker, {}));
    for (const label of ["Oven Interior", "Refrigerator Interior", "Refrigerator + Oven Bundle", "Inside Cabinets &amp; Drawers", "Extra Pet Hair Removal", "Total sofa/couch seats", "Interior Window Detailing", "Exterior Window Cleaning", "Custom add-ons (Other)", "Add custom add-on"]) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain("Carpet Shampooing");
  });
});

describe("agreed quote email add-ons", () => {
  it("lists standard and custom add-ons in the invitation email", () => {
    const email = buildAgreedQuoteInvitationEmail({
      customerName: "Jane",
      agreedPriceLabel: "$433.00",
      authenticatedLink: "https://example.test/accept",
      addOnLines: [
        { label: "Refrigerator + Oven Bundle", amount: 55 },
        { label: "Extra wall cleaning", amount: 40 },
      ],
    });
    expect(email.text).toContain("Extra wall cleaning ($40.00)");
    expect(email.html).toContain("Refrigerator + Oven Bundle ($55.00)");
  });

  it("escapes custom add-on labels in HTML", () => {
    const email = buildAgreedQuoteInvitationEmail({
      customerName: "Jane",
      agreedPriceLabel: "$100.00",
      authenticatedLink: "https://example.test/accept",
      addOnLines: [{ label: "<b>x</b>", amount: 5 }],
    });
    expect(email.html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
});
