"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  formatCountdown,
  getActiveFirstCleaningOffer,
  getCountdownParts,
  OFFER_TIMEZONE,
  type ActiveFirstCleaningOffer,
} from "@/lib/offers/first-cleaning-offer";

interface HeroOfferBadgeProps {
  /**
   * Server-rendered instant (ISO string) that seeds the first render, so the
   * server HTML and the first client render match (no hydration mismatch).
   * Defaults to the current time when omitted (tests).
   */
  nowIso?: string;
  /** Quote page link (kept for city-aware callers); defaults to "/quote". */
  quoteHref?: string;
}

interface OfferSnapshot {
  asOfMs: number;
  offer: ActiveFirstCleaningOffer | null;
}

function computeSnapshot(asOfMs: number): OfferSnapshot {
  return { asOfMs, offer: getActiveFirstCleaningOffer(new Date(asOfMs)) };
}

/** "Ends Dec 31, 11:59 PM CT" — expiresAt is exclusive, so use the last active minute. */
export function formatHeroOfferEndsLabel(expiresAt: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: OFFER_TIMEZONE,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(new Date(new Date(expiresAt).getTime() - 60_000));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `Ends ${get("month")} ${get("day")}, ${get("hour")}:${get("minute")} ${get("dayPeriod")} CT`;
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

function ClockIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 shrink-0">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

/**
 * Turquoise rounded first-cleaning offer label shown directly above the
 * homepage headline (approved "option 1" design), with a compact timing line
 * showing the end date and the live countdown from the old offer box.
 * Links to the quote page. Renders nothing when no first-cleaning offer is
 * active, including when the offer ends while the page is open.
 */
export default function HeroOfferBadge({ nowIso, quoteHref = "/quote" }: HeroOfferBadgeProps) {
  const [snapshot, setSnapshot] = useState<OfferSnapshot>(() =>
    computeSnapshot(nowIso ? new Date(nowIso).getTime() : Date.now())
  );

  useEffect(() => {
    const tick = () => setSnapshot(computeSnapshot(Date.now()));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const { offer, asOfMs } = snapshot;
  if (!offer) return null;

  // Null when the offer has no scheduled end (New Year offer): show only
  // "Limited-time offer", with no end date and no countdown.
  const endsLabel = offer.expiresAt ? formatHeroOfferEndsLabel(offer.expiresAt) : null;
  const countdownText =
    offer.showCountdown && offer.expiresAt
      ? formatCountdown(getCountdownParts(new Date(asOfMs), offer.expiresAt))
      : null;

  return (
    <span className="mb-3 mt-1 inline-flex max-w-full flex-col items-start md:mb-[18px] md:mt-0">
      <Link
        href={quoteHref}
        aria-label={`New customers save up to ${offer.percent}% on their first cleaning. Get my cleaning quote.`}
        data-testid="hero-offer-badge"
        className="inline-flex max-w-full items-center gap-[9px] rounded-[22px] bg-[#58c7c9] py-1.5 pl-1.5 pr-3.5 text-[13.5px] font-semibold leading-[1.25] tracking-[-0.005em] text-[#0f2a33] no-underline shadow-[0_6px_18px_rgba(23,35,60,0.14),inset_0_0_0_1px_rgba(255,255,255,0.35)] transition-transform hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#133c40] md:gap-2.5 md:whitespace-nowrap md:rounded-full md:pr-4 md:text-[15px] md:leading-normal"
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
      <span
        data-testid="hero-offer-timer"
        className="mt-1.5 inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 pl-2 text-[11.5px] font-medium leading-snug text-[#17696b] md:text-[12.5px]"
      >
        <span className="inline-flex items-center gap-x-1.5 max-[359px]:flex-wrap sm:whitespace-nowrap">
          <ClockIcon />
          <span className="font-semibold">Limited-time offer</span>
          {endsLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span>{endsLabel}</span>
            </>
          )}
        </span>
        {countdownText && (
          <span className="inline-flex items-center gap-x-1.5 whitespace-nowrap">
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="tabular-nums" data-testid="hero-offer-countdown">
              {countdownText}
            </span>
          </span>
        )}
      </span>
    </span>
  );
}
