import Link from "next/link";
import { getActiveFirstCleaningOffer } from "@/lib/offers/first-cleaning-offer";

interface HeroOfferBadgeProps {
  /** Optional fixed clock for tests; defaults to the request time. */
  nowIso?: string;
}

/**
 * Small first-cleaning offer badge overlaid on the homepage hero photo.
 * Mobile/tablet: top-right corner of the photo above the headline.
 * Desktop (lg+): the kitchen area above the sofa, upper-right of the hero card.
 * Renders nothing when no first-cleaning offer is active.
 */
export default function HeroOfferBadge({ nowIso }: HeroOfferBadgeProps) {
  const offer = getActiveFirstCleaningOffer(nowIso ? new Date(nowIso) : new Date());
  if (!offer) return null;

  return (
    <Link
      href="/quote"
      aria-label={`Limited-time offer: up to ${offer.percent}% off your first cleaning. Get my cleaning quote.`}
      data-testid="hero-offer-badge"
      className="absolute right-3 top-3 z-20 flex flex-col items-center rounded-[14px] border border-[#58c7c9]/60 bg-[#133c40]/95 px-3 py-2 text-center text-white shadow-[0_8px_24px_rgba(23,35,60,0.28)] backdrop-blur-sm transition-transform hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58c7c9] md:right-4 md:top-4 lg:right-auto lg:left-[67%] lg:top-[19%] lg:px-4 lg:py-3"
    >
      <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#58c7c9] lg:text-[11px]">
        New customers
      </span>
      <span className="mt-0.5 text-[15px] font-bold leading-tight lg:text-xl">
        Up to {offer.percent}% off
      </span>
      <span className="text-[11px] font-medium leading-tight text-white/90 lg:text-[13px]">
        your first cleaning
      </span>
    </Link>
  );
}
