import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GoogleReviewsCarousel from "./GoogleReviewsCarousel";
import type { PublicFeaturedReview } from "@/lib/google-reviews/types";

const FIXTURE_REVIEWS: PublicFeaturedReview[] = [
  {
    id: "rev-1",
    reviewerDisplayName: "Alice M.",
    reviewerPhotoUrl: null,
    starRating: 5,
    reviewText: "Spotless kitchen and bathrooms. Arrived right on time.",
    reviewCreatedAt: "2026-10-15T12:00:00.000Z",
    displayOrder: 1,
  },
  {
    id: "rev-2",
    reviewerDisplayName: "Carlos R.",
    reviewerPhotoUrl: null,
    starRating: 5,
    reviewText: "Best deep clean we have ever booked in Frisco.",
    reviewCreatedAt: "2026-10-10T12:00:00.000Z",
    displayOrder: 2,
  },
];

describe("GoogleReviewsCarousel", () => {
  it("renders the simplified heading and intro while preserving Google attribution, cards, controls, and listing link", () => {
    const html = renderToStaticMarkup(
      createElement(GoogleReviewsCarousel, {
        reviews: FIXTURE_REVIEWS,
        overallRating: 4.9,
        totalReviewCount: 42,
        listingUrl: "https://g.page/r/cleanperfecto/review",
      })
    );

    expect(html).toContain("What our customers say");
    expect(html).toContain("Selected Google reviews.");
    expect(html).not.toContain("Featured Google Reviews");
    expect(html).not.toContain("A curated selection from our verified Google Business Profile.");

    // Google attribution, actual rating, and count
    expect(html).toContain("4.9");
    expect(html).toContain("(42 reviews)");
    expect(html).toContain('viewBox="0 0 48 48"');

    // Featured cards in order
    const firstIdx = html.indexOf("Alice M.");
    const secondIdx = html.indexOf("Carlos R.");
    expect(firstIdx).toBeGreaterThan(-1);
    expect(secondIdx).toBeGreaterThan(firstIdx);
    expect(html).toContain("Spotless kitchen and bathrooms. Arrived right on time.");
    expect(html).toContain("Best deep clean we have ever booked in Frisco.");

    // Carousel controls and Google link
    expect(html).toContain('aria-label="Previous review"');
    expect(html).toContain('aria-label="Next review"');
    expect(html).toContain('href="https://g.page/r/cleanperfecto/review"');
    expect(html).toContain("See all reviews on Google");
  });
});
