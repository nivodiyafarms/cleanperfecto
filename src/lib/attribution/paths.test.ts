import { describe, expect, it } from "vitest";
import { shouldSkipAttributionCapture } from "./paths";

describe("shouldSkipAttributionCapture", () => {
  it("captures public marketing pages", () => {
    expect(shouldSkipAttributionCapture("/")).toBe(false);
    expect(shouldSkipAttributionCapture("/quote")).toBe(false);
    expect(shouldSkipAttributionCapture("/locations/frisco")).toBe(false);
    expect(shouldSkipAttributionCapture("/privacy")).toBe(false);
  });

  it("skips admin, account, auth, and private booking pages", () => {
    expect(shouldSkipAttributionCapture("/admin")).toBe(true);
    expect(shouldSkipAttributionCapture("/admin/quotes")).toBe(true);
    expect(shouldSkipAttributionCapture("/my/cleanings")).toBe(true);
    expect(shouldSkipAttributionCapture("/booking/abc")).toBe(true);
    expect(shouldSkipAttributionCapture("/quote/11111111-1111-1111-1111-111111111111/booking")).toBe(
      true
    );
  });
});
