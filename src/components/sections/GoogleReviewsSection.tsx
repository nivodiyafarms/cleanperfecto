import { createSupabaseGoogleReviewsRepository } from "@/lib/google-reviews/repository";
import { getGoogleReviewsListingUrl } from "@/lib/google-reviews/config";
import GoogleReviewsCarousel from "./GoogleReviewsCarousel";

function GoogleReviewsFallbackLink({ listingUrl }: { listingUrl: string | null }) {
  if (!listingUrl) return null;

  return (
    <div className="bg-background px-6 pt-4 pb-0 text-center lg:px-8">
      <a
        href={listingUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-[44px] items-center text-sm font-medium text-muted underline underline-offset-4 transition-colors hover:text-foreground"
      >
        Read our reviews on Google
      </a>
    </div>
  );
}

/**
 * Server Component: reads exclusively through the public_* views
 * (getFeaturedReviews / getPublicRatingSummary in repository.ts) — never
 * the raw tables — so content older than the 30-day retention window is
 * excluded at the query layer, not just by a check here. When fresh reviews
 * are unavailable (zero featured reviews, no rating summary, or a repository
 * error), renders a minimal centered plain-text fallback link to Google if
 * GOOGLE_BUSINESS_PROFILE_LISTING_URL is configured, or nothing at all if
 * unset.
 */
export default async function GoogleReviewsSection({ variant = "default" }: { variant?: "default" | "reference" } = {}) {
  const listingUrl = getGoogleReviewsListingUrl();
  let reviews;
  let rating;

  try {
    const repo = createSupabaseGoogleReviewsRepository();
    [reviews, rating] = await Promise.all([repo.getFeaturedReviews(), repo.getPublicRatingSummary()]);
  } catch {
    return <GoogleReviewsFallbackLink listingUrl={listingUrl} />;
  }

  if (reviews.length === 0 || rating === null) {
    return <GoogleReviewsFallbackLink listingUrl={listingUrl} />;
  }

  return (
    <GoogleReviewsCarousel reviews={reviews} overallRating={rating.overallRating} totalReviewCount={rating.totalReviewCount} listingUrl={listingUrl} variant={variant} />
  );
}
