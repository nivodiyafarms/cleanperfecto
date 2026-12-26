import Link from "next/link";
import {
  FIRST_CLEANING_OFFER_TERMS_HREF,
  getActiveOfferContent,
} from "@/lib/offers/offer-popup";

interface RewardsOngoingOfferProps {
  /** Optional fixed clock for tests; defaults to the request time. */
  nowIso?: string;
}

/**
 * Ongoing first-cleaning offer card at the top of Offers & Rewards.
 * Renders nothing when no offer is active.
 */
export default function RewardsOngoingOffer({ nowIso }: RewardsOngoingOfferProps) {
  const content = getActiveOfferContent(nowIso ? new Date(nowIso) : new Date());
  if (!content) return null;

  return (
    <section
      aria-labelledby="ongoing-offer-heading"
      className="mb-10 overflow-hidden rounded-[20px] bg-[#133c40] text-white shadow-sm"
    >
      <div className="px-5 py-6 sm:px-7 sm:py-7">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#58c7c9]">
          Ongoing offer · {content.eyebrow}
        </p>
        <h2 id="ongoing-offer-heading" className="mt-3 text-2xl font-semibold leading-snug tracking-tight sm:text-3xl">
          {content.headline}
        </h2>
        <p className="mt-3 inline-flex rounded-full border border-[#58c7c9]/50 px-3 py-1 text-xs font-medium text-white/90">
          {content.endsLabel}
        </p>
        <p className="mt-4 text-sm leading-relaxed text-white/85">
          {content.qualification}{" "}
          <Link
            href={FIRST_CLEANING_OFFER_TERMS_HREF}
            className="font-semibold text-[#58c7c9] underline underline-offset-2"
          >
            See terms
          </Link>
        </p>
        <Link
          href="/quote"
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-[10px] bg-[#58c7c9] px-5 py-3 text-base font-semibold text-[#17233c] transition-colors hover:bg-[#46b6b8] sm:w-auto"
        >
          {content.ctaLabel}
        </Link>
      </div>
    </section>
  );
}
