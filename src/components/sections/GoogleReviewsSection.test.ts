import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicFeaturedReview } from "@/lib/google-reviews/types";

const mockGetFeaturedReviews = vi.fn<() => Promise<PublicFeaturedReview[]>>();
const mockGetPublicRatingSummary = vi.fn<() => Promise<{ overallRating: number; totalReviewCount: number } | null>>();

vi.mock("@/lib/google-reviews/repository", () => ({
  createSupabaseGoogleReviewsRepository: () => ({
    getFeaturedReviews: mockGetFeaturedReviews,
    getPublicRatingSummary: mockGetPublicRatingSummary,
  }),
}));

const { default: GoogleReviewsSection } = await import("./GoogleReviewsSection");

const LISTING_URL = "https://g.page/r/cleanperfecto/review";

const SAMPLE_REVIEWS: PublicFeaturedReview[] = [
  {
    id: "rev-1",
    reviewerDisplayName: "Alice M.",
    reviewerPhotoUrl: null,
    starRating: 5,
    reviewText: "Spotless kitchen and bathrooms.",
    reviewCreatedAt: "2026-10-15T12:00:00.000Z",
    displayOrder: 1,
  },
];

beforeEach(() => {
  mockGetFeaturedReviews.mockReset();
  mockGetPublicRatingSummary.mockReset();
  delete process.env.GOOGLE_BUSINESS_PROFILE_LISTING_URL;
});

afterEach(() => {
  delete process.env.GOOGLE_BUSINESS_PROFILE_LISTING_URL;
});

describe("GoogleReviewsSection", () => {
  it("renders minimal fallback link when no featured reviews exist and listing URL is set", async () => {
    process.env.GOOGLE_BUSINESS_PROFILE_LISTING_URL = LISTING_URL;
    mockGetFeaturedReviews.mockResolvedValue([]);
    mockGetPublicRatingSummary.mockResolvedValue(null);

    const element = await GoogleReviewsSection();
    const html = renderToStaticMarkup(element);

    expect(html).toContain("Read our reviews on Google");
    expect(html).toContain(`href="${LISTING_URL}"`);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("min-h-[44px]");
    expect(html).not.toContain("What our customers say");
  });

  it("renders nothing when no featured reviews exist and listing URL is unset", async () => {
    mockGetFeaturedReviews.mockResolvedValue([]);
    mockGetPublicRatingSummary.mockResolvedValue(null);

    const element = await GoogleReviewsSection();
    const html = renderToStaticMarkup(element);

    expect(html).toBe("");
  });

  it("renders the carousel without the fallback link when fresh reviews exist", async () => {
    process.env.GOOGLE_BUSINESS_PROFILE_LISTING_URL = LISTING_URL;
    mockGetFeaturedReviews.mockResolvedValue(SAMPLE_REVIEWS);
    mockGetPublicRatingSummary.mockResolvedValue({ overallRating: 4.9, totalReviewCount: 42 });

    const element = await GoogleReviewsSection();
    const html = renderToStaticMarkup(element);

    expect(html).toContain("What our customers say");
    expect(html).toContain("See all reviews on Google");
    expect(html).not.toContain("Read our reviews on Google");
  });

  it("renders the fallback link on repository error when listing URL is set, and nothing when unset", async () => {
    mockGetFeaturedReviews.mockRejectedValue(new Error("db down"));
    mockGetPublicRatingSummary.mockRejectedValue(new Error("db down"));

    process.env.GOOGLE_BUSINESS_PROFILE_LISTING_URL = LISTING_URL;
    const withUrlHtml = renderToStaticMarkup(await GoogleReviewsSection());
    expect(withUrlHtml).toContain("Read our reviews on Google");
    expect(withUrlHtml).toContain(`href="${LISTING_URL}"`);

    delete process.env.GOOGLE_BUSINESS_PROFILE_LISTING_URL;
    const withoutUrlHtml = renderToStaticMarkup(await GoogleReviewsSection());
    expect(withoutUrlHtml).toBe("");
  });
});
