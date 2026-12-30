import { describe, expect, it } from "vitest";
import { isAllowedLandingPath, listAllowedLandingPaths } from "./landing-paths";

describe("landing path allowlist", () => {
  it("allows static public marketing routes", () => {
    expect(isAllowedLandingPath("/")).toBe(true);
    expect(isAllowedLandingPath("/quote")).toBe(true);
    expect(isAllowedLandingPath("/locations")).toBe(true);
    expect(isAllowedLandingPath("/privacy")).toBe(true);
  });

  it("allows published city pages and rejects unpublished / private paths", () => {
    expect(isAllowedLandingPath("/locations/frisco")).toBe(true);
    expect(isAllowedLandingPath("/locations/plano")).toBe(true);
    // McKinney is directory-only (unpublished) in the location catalog.
    expect(isAllowedLandingPath("/locations/mckinney")).toBe(false);
    expect(isAllowedLandingPath("/admin")).toBe(false);
    expect(isAllowedLandingPath("/my/cleanings")).toBe(false);
    expect(isAllowedLandingPath("/booking/abc")).toBe(false);
    expect(isAllowedLandingPath("/locations/frisco/extra")).toBe(false);
  });

  it("includes every published city under /locations/", () => {
    const allowed = listAllowedLandingPaths();
    expect(allowed).toContain("/locations/frisco");
    expect(allowed).toContain("/locations/denton");
    expect(allowed.some((path) => path === "/locations/mckinney")).toBe(false);
  });
});
