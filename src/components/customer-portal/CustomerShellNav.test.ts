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

  it("shows the current section in the collapsed disclosure control", () => {
    const html = renderToStaticMarkup(createElement(CustomerShellNav));
    expect(html).toContain("My Cleanings");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("aria-controls=");
    expect(html).toContain("My Account");
    expect(html).toContain("CleanPerfecto");
  });

  it("does not use menu/menuitem roles — disclosure with normal links", () => {
    const html = renderToStaticMarkup(createElement(CustomerShellNav));
    expect(html).not.toContain('role="menu"');
    expect(html).not.toContain('role="menuitem"');
    expect(html).not.toContain('role="none"');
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

describe("CustomerShellNav open disclosure markup", () => {
  it("limits panel height and scrolls internally when expanded", async () => {
    // Force open by rendering with a path and simulating the open panel via
    // a second render path: open state is client-only, so assert the class
    // contract from source for the max-height scroll container.
    const fs = await import("node:fs");
    const source = fs.readFileSync("src/components/customer-portal/CustomerShellNav.tsx", "utf8");
    expect(source).toContain("max-h-[calc(100dvh-11rem)]");
    expect(source).toContain("overflow-y-auto");
    expect(source).not.toContain('role="menu"');
    expect(source).not.toContain('role="menuitem"');
  });
});
