import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname(),
}));

vi.mock("@/lib/customer-portal/actions/auth-actions", () => ({
  signOutAction: async () => undefined,
}));

import CustomerShellNav from "./CustomerShellNav";

let pathname = "/my/cleanings";
function mockPathname() {
  return pathname;
}

describe("CustomerShellNav", () => {
  beforeEach(() => {
    pathname = "/my/cleanings";
  });

  it("shows the current section in the collapsed mobile control", () => {
    const html = renderToStaticMarkup(createElement(CustomerShellNav));
    expect(html).toContain("My Cleanings");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("My Account");
    expect(html).toContain("CleanPerfecto");
  });

  it("keeps existing desktop tab labels", () => {
    const html = renderToStaticMarkup(createElement(CustomerShellNav));
    for (const label of ["Home", "My Cleanings", "My Package", "Payments", "Invoices", "Receipts", "Consent", "Profile", "Rewards", "Sign out"]) {
      expect(html).toContain(label);
    }
  });

  it("marks nested invoice detail as Invoices on desktop", () => {
    pathname = "/my/invoices/inv-1";
    const html = renderToStaticMarkup(createElement(CustomerShellNav));
    expect(html).toMatch(/aria-current="page"/);
    expect(html).toContain("Invoices");
  });
});
