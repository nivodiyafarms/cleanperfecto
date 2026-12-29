import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname(),
}));

vi.mock("@/lib/admin/actions/auth-actions", () => ({
  signOutAction: async () => undefined,
}));

import AdminShellNav from "./AdminShellNav";

let pathname = "/admin/requests";
function mockPathname() {
  return pathname;
}

describe("AdminShellNav", () => {
  beforeEach(() => {
    pathname = "/admin/requests";
  });

  it("renders a mobile hamburger with aria-expanded and the current page title", () => {
    const html = renderToStaticMarkup(createElement(AdminShellNav, { role: "owner_admin" }));
    expect(html).toContain('aria-label="Open navigation menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Requests");
    expect(html).toContain("CleanPerfecto Admin");
    expect(html).toContain("Sign out");
  });

  it("marks the active desktop link with aria-current for nested detail paths", () => {
    pathname = "/admin/agreed-quotes/inv-99";
    const html = renderToStaticMarkup(createElement(AdminShellNav, { role: "operations" }));
    expect(html).toMatch(/aria-current="page"[^>]*>Agreed Quotes<|>Agreed Quotes<\/a[^>]*aria-current="page"/);
    expect(html).toContain("Schedule");
    expect(html).toContain("Referrals");
  });
});
