import Link from "next/link";
import { getActiveFirstCleaningOffer } from "@/lib/offers/first-cleaning-offer";

interface HeroOfferBadgeProps {
  /** Optional fixed clock for tests; defaults to the request time. */
  nowIso?: string;
  /** Quote page link (kept for city-aware callers); defaults to "/quote". */
  quoteHref?: string;
}

function GiftIcon() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-[#133c40] text-[#8fe0e1]"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-[60%] w-[60%]">
        <rect x="3" y="8" width="18" height="4" rx="1" />
        <path d="M12 8v13" />
        <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
        <path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8" />
        <path d="M16.5 8a2.5 2.5 0 0 0 0-5C13 3 12 8 12 8" />
      </svg>
    </span>
  );
}

function ArrowIcon() {
  return (
    <span aria-hidden="true" className="inline-flex h-[14px] w-[14px] shrink-0 md:h-4 md:w-4">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="h-full w-full">
        <path d="M5 12h14" />
        <path d="m13 6 6 6-6 6" />
      </svg>
    </span>
  );
}

/**
 * Turquoise rounded first-cleaning offer label shown directly above the
 * homepage headline (approved "option 1" design). Links to the quote page.
 * Renders nothing when no first-cleaning offer is active.
 */
export default function HeroOfferBadge({ nowIso, quoteHref = "/quote" }: HeroOfferBadgeProps) {
  const offer = getActiveFirstCleaningOffer(nowIso ? new Date(nowIso) : new Date());
  if (!offer) return null;

  return (
    <Link
      href={quoteHref}
      aria-label={`New customers save up to ${offer.percent}% on their first cleaning. Get my cleaning quote.`}
      data-testid="hero-offer-badge"
      className="mb-3 mt-1 inline-flex max-w-full items-center gap-[9px] rounded-[22px] bg-[#58c7c9] py-1.5 pl-1.5 pr-3.5 text-[13.5px] font-semibold leading-[1.25] tracking-[-0.005em] text-[#0f2a33] no-underline shadow-[0_6px_18px_rgba(23,35,60,0.14),inset_0_0_0_1px_rgba(255,255,255,0.35)] transition-transform hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#133c40] md:mb-[18px] md:mt-0 md:gap-2.5 md:whitespace-nowrap md:rounded-full md:pr-4 md:text-[15px] md:leading-normal"
    >
      <GiftIcon />
      <span className="flex flex-col md:block">
        <span>
          New customers save <b className="font-extrabold">up to {offer.percent}%</b>
        </span>{" "}
        <span>on their first cleaning</span>
      </span>
      <ArrowIcon />
    </Link>
  );
}
