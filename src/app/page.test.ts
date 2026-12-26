import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Home page section order", () => {
  it("renders Hero, then the reference-matched main flow, then the expandable extra content", () => {
    const source = readFileSync(resolve(process.cwd(), "src/app/page.tsx"), "utf8");
    const mainMatch = source.match(/<main[^>]*>([\s\S]*?)<\/main>/);
    expect(mainMatch, "<main> block should exist in src/app/page.tsx").not.toBeNull();

    const mainContent = mainMatch![1];
    const sections = [
      "<Hero />",
      '<RealResultsSection variant="reference" />',
      "<HomeServices />",
      '<GoogleReviewsSection variant="reference" />',
      "<HomeHowItWorks />",
      "<HomeFaq />",
      "<HomeFinalCta />",
      "<FirstCleaningOfferBadge",
      "<CleaningServiceSelector />",
      "<ServicesGrid />",
      "<ServiceComparison />",
      "<StartingPrices />",
      "<PropertySpecializations />",
      "<ServiceArea />",
      "<QuoteSection />",
    ];

    const positions = sections.map((tag) => {
      const idx = mainContent.indexOf(tag);
      expect(idx, `${tag} should be rendered inside <main>`).toBeGreaterThanOrEqual(0);
      return idx;
    });

    for (let i = 1; i < positions.length; i++) {
      expect(positions[i], `${sections[i]} should appear after ${sections[i - 1]}`).toBeGreaterThan(positions[i - 1]);
    }
  });
});
