import { describe, expect, it } from "vitest";
import { sanitizeInitialCity } from "@/lib/quote/sanitize-city-param";

describe("sanitizeInitialCity", () => {
  it("trims and normalizes valid city query values", () => {
    expect(sanitizeInitialCity("Lewisville")).toBe("Lewisville");
    expect(sanitizeInitialCity("  The   Colony  ")).toBe("The Colony");
    expect(sanitizeInitialCity(["Fort Worth", "Dallas"])).toBe("Fort Worth");
  });

  it("strips unsafe characters and caps length", () => {
    expect(sanitizeInitialCity("<script>Frisco</script>")).toBe("scriptFrisco/script");
    expect(sanitizeInitialCity("a".repeat(120))).toHaveLength(80);
  });

  it("returns empty string for missing or blank values", () => {
    expect(sanitizeInitialCity(undefined)).toBe("");
    expect(sanitizeInitialCity("   ")).toBe("");
  });
});
