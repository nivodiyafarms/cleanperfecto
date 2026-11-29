import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Requirement D: nothing request-controlled may change pricing or display
 * time in any environment. The Preview-only ?offer_time_override path and
 * resolveOfferTime helper are removed; tests inject clocks only.
 */
describe("offer time override removed", () => {
  const sources = [
    "src/lib/offers/first-cleaning-offer.ts",
    "src/app/page.tsx",
    "src/app/quote/page.tsx",
    "src/components/hero/Hero.tsx",
    "src/components/quote-wizard/QuoteWizard.tsx",
  ];

  it.each(sources)("%s has no offer_time_override or resolveOfferTime", (path) => {
    const source = readFileSync(path, "utf8");
    expect(source).not.toMatch(/offer_time_override/);
    expect(source).not.toMatch(/resolveOfferTime/);
  });

  it("first-cleaning-offer module no longer exports resolveOfferTime", async () => {
    const mod = await import("@/lib/offers/first-cleaning-offer");
    expect("resolveOfferTime" in mod).toBe(false);
  });

  it("quote page seeds nowIso from the server clock with no query override", () => {
    const source = readFileSync("src/app/quote/page.tsx", "utf8");
    expect(source).toMatch(/nowIso=\{nowIso\}/);
    expect(source).toMatch(/new Date\(\)\.toISOString\(\)/);
    expect(source).not.toMatch(/offer_time_override/);
    expect(source).not.toMatch(/searchParams.*nowIso|nowIso.*searchParams/);
  });
});
