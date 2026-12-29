import { describe, expect, it } from "vitest";
import {
  ADMIN_DESKTOP_MIN_WIDTH_PX,
  CUSTOMER_DESKTOP_MIN_WIDTH_PX,
  isPortalMenuOpen,
  menuPathAfterPathnameChange,
  menuPathAfterViewportChange,
  shouldUseAdminDrawer,
  shouldUseCustomerDropdown,
  toggleMenuPath,
} from "./portal-nav-chrome";

describe("admin drawer breakpoint", () => {
  it("keeps the hamburger drawer through 1279px including common tablet widths", () => {
    for (const width of [320, 375, 390, 430, 768, 1024, 1279]) {
      expect(shouldUseAdminDrawer(width), `drawer at ${width}`).toBe(true);
    }
  });

  it("switches to horizontal nav at 1280px and above", () => {
    expect(ADMIN_DESKTOP_MIN_WIDTH_PX).toBe(1280);
    expect(shouldUseAdminDrawer(1280)).toBe(false);
    expect(shouldUseAdminDrawer(1440)).toBe(false);
  });
});

describe("customer dropdown breakpoint", () => {
  it("uses the disclosure below the lg (1024) breakpoint", () => {
    expect(CUSTOMER_DESKTOP_MIN_WIDTH_PX).toBe(1024);
    expect(shouldUseCustomerDropdown(1023)).toBe(true);
    expect(shouldUseCustomerDropdown(1024)).toBe(false);
  });
});

describe("pathname change closes menus (Back/Forward safe)", () => {
  it("clears the stored path whenever the pathname changes", () => {
    expect(menuPathAfterPathnameChange("/admin/requests", "/admin/requests", "/admin")).toBeNull();
    expect(menuPathAfterPathnameChange("/my/cleanings", "/my/cleanings", "/my")).toBeNull();
  });

  it("keeps the stored path when the pathname is unchanged", () => {
    expect(menuPathAfterPathnameChange("/admin/requests", "/admin/requests", "/admin/requests")).toBe("/admin/requests");
  });

  it("does not reopen after Back: open on A, navigate to B clears, Back to A stays closed", () => {
    let menuPath: string | null = "/admin/requests";
    // User navigates away (or Back/Forward lands on a different path).
    menuPath = menuPathAfterPathnameChange(menuPath, "/admin/requests", "/admin");
    expect(menuPath).toBeNull();
    expect(isPortalMenuOpen(menuPath, "/admin")).toBe(false);
    // Browser Back returns to /admin/requests — menuPath is still null, so closed.
    expect(isPortalMenuOpen(menuPath, "/admin/requests")).toBe(false);
  });

  it("isPortalMenuOpen requires an exact path match", () => {
    expect(isPortalMenuOpen("/admin/requests", "/admin/requests")).toBe(true);
    expect(isPortalMenuOpen("/admin/requests", "/admin")).toBe(false);
    expect(isPortalMenuOpen(null, "/admin/requests")).toBe(false);
  });
});

describe("viewport widen closes drawer/dropdown", () => {
  it("clears admin menuPath when crossing into desktop width", () => {
    expect(
      menuPathAfterViewportChange("/admin/requests", 1280, shouldUseAdminDrawer)
    ).toBeNull();
    expect(
      menuPathAfterViewportChange("/admin/requests", 1024, shouldUseAdminDrawer)
    ).toBe("/admin/requests");
  });

  it("clears customer menuPath when crossing into desktop width", () => {
    expect(
      menuPathAfterViewportChange("/my/cleanings", 1024, shouldUseCustomerDropdown)
    ).toBeNull();
    expect(
      menuPathAfterViewportChange("/my/cleanings", 390, shouldUseCustomerDropdown)
    ).toBe("/my/cleanings");
  });
});

describe("toggleMenuPath", () => {
  it("opens for the current path and closes when already open", () => {
    expect(toggleMenuPath(null, "/admin")).toBe("/admin");
    expect(toggleMenuPath("/admin", "/admin")).toBeNull();
    expect(toggleMenuPath("/admin", "/admin/requests")).toBe("/admin/requests");
  });
});
