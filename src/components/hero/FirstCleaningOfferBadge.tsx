"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  DECEMBER_BOOKING_DEADLINE_COPY,
  DECEMBER_OFFER_HEADLINE,
  DECEMBER_OFFER_QUALIFICATION,
  DECEMBER_OFFER_SUPPORTING,
  NEW_YEAR_OFFER_HEADLINE,
  NEW_YEAR_OFFER_SUPPORTING,
  formatCountdown,
  getActiveFirstCleaningOffer,
  getCountdownParts,
  type ActiveFirstCleaningOffer,
} from "@/lib/offers/first-cleaning-offer";
import { HOMEPAGE_BANNER_HEADLINE, REWARDS_PAGE_HREF } from "@/lib/referrals/copy";

const LAUNCH_SUPPORTING_TEXT = "Launch Month Special · Ends August 31";
const STANDARD_SUPPORTING_TEXT = "New customers · Standard, Deep & Move-In/Move-Out";
const DEADLINE_LABEL_LAUNCH = "Offer ends August 31, 2026 at 11:59 PM Central Time";
const DEADLINE_LABEL_STANDARD = "Offer ends November 30, 2026 at 11:59 PM Central Time";
const DEADLINE_LABEL_DECEMBER = DECEMBER_BOOKING_DEADLINE_COPY;
// The "Up to" qualifier and this note are required together: the $99
// minimum service total can reduce the effective discount on smaller jobs
// below the advertised percentage, so the badge must never imply every job
// gets the full percentage off.
const MINIMUM_SERVICE_TOTAL_NOTE = "*$99 minimum service total applies.";
// Anchor on /terms for the first-cleaning offer section (id exists on the terms page).
const FIRST_CLEANING_OFFER_TERMS_HREF = "/terms#first-cleaning-offer";

interface OfferSnapshot {
  asOfMs: number;
  offer: ActiveFirstCleaningOffer | null;
}

function computeSnapshot(asOfMs: number): OfferSnapshot {
  return { asOfMs, offer: getActiveFirstCleaningOffer(new Date(asOfMs)) };
}

interface FirstCleaningOfferBadgeProps {
  /** Server-rendered instant (ISO string) used to seed the first client render so hydration never mismatches. */
  nowIso: string;
  /** "homepage" renders the simplified hero offer box with the referral link inside and keeps referral visible after expiry. */
  variant?: "default" | "homepage";
}

/**
 * Seeded from the server-rendered instant so the first client render is a
 * pure function of props and matches SSR exactly. A client-only interval
 * then re-evaluates the active offer every second against the visitor's
 * own clock, which also makes offer-phase transitions (and the countdown
 * reaching zero) happen live without a redeploy. When no offer is active,
 * renders nothing in default mode, or keeps the referral message visible in
 * homepage mode.
 */
export default function FirstCleaningOfferBadge({
  nowIso,
  variant = "default",
}: FirstCleaningOfferBadgeProps) {
  const [snapshot, setSnapshot] = useState<OfferSnapshot>(() =>
    computeSnapshot(new Date(nowIso).getTime())
  );

  useEffect(() => {
    const tick = () => setSnapshot(computeSnapshot(Date.now()));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const { offer, asOfMs } = snapshot;

  if (variant === "homepage") {
    const isDecember = offer?.offerType === "december";
    const countdownText =
      offer && offer.showCountdown && offer.expiresAt
        ? formatCountdown(getCountdownParts(new Date(asOfMs), offer.expiresAt))
        : null;
    const deadlineLabel =
      offer?.offerType === "launch"
        ? DEADLINE_LABEL_LAUNCH
        : offer?.offerType === "standard"
          ? DEADLINE_LABEL_STANDARD
          : DEADLINE_LABEL_DECEMBER;
    const homepageEndsLabel =
      offer?.offerType === "launch"
        ? "Ends August 31, 11:59 PM CT"
        : offer?.offerType === "standard"
          ? "Ends November 30, 11:59 PM CT"
          : "Ends Dec 31, 11:59 PM CT";

    return (
      <div
        className={
          isDecember
            ? "inline-flex flex-col gap-1.5 rounded-2xl border border-primary/50 bg-[#133c40] px-5 py-3 shadow-sm sm:py-3.5"
            : "inline-flex flex-col gap-1.5 rounded-2xl border border-primary/40 bg-[#133c40] px-5 py-3 shadow-sm sm:py-3.5"
        }
      >
        {offer && (
          <>
            <p className="text-sm font-semibold leading-snug text-white sm:text-base">
              {offer.offerType === "newyear"
                ? NEW_YEAR_OFFER_HEADLINE
                : `Get ${offer.percent}% off your first cleaning`}
            </p>
            {countdownText && (
              <p className="text-xs font-medium tabular-nums text-white/85">
                <span aria-hidden="true">
                  {homepageEndsLabel} · {countdownText}
                </span>
                <span className="sr-only">{deadlineLabel}</span>
              </p>
            )}
          </>
        )}

        <p className="text-xs text-white/85 sm:text-sm">
          {HOMEPAGE_BANNER_HEADLINE}{" "}
          <Link
            href={REWARDS_PAGE_HREF}
            className="font-semibold text-primary underline underline-offset-2 hover:text-primary/85"
          >
            Learn more
          </Link>
        </p>
      </div>
    );
  }

  if (!offer) {
    return null;
  }

  const countdownText =
    offer.showCountdown && offer.expiresAt
      ? formatCountdown(getCountdownParts(new Date(asOfMs), offer.expiresAt))
      : null;

  const isDecember = offer.offerType === "december";

  const isNewYear = offer.offerType === "newyear";

  const supportingText =
    offer.offerType === "launch"
      ? LAUNCH_SUPPORTING_TEXT
      : offer.offerType === "standard"
        ? STANDARD_SUPPORTING_TEXT
        : isNewYear
          ? NEW_YEAR_OFFER_SUPPORTING
          : DECEMBER_OFFER_SUPPORTING;

  const deadlineLabel =
    offer.offerType === "launch"
      ? DEADLINE_LABEL_LAUNCH
      : offer.offerType === "standard"
        ? DEADLINE_LABEL_STANDARD
        : DEADLINE_LABEL_DECEMBER;

  const offerEndsLabel =
    offer.offerType === "launch"
      ? "Offer ends August 31, 11:59 PM CT"
      : offer.offerType === "standard"
        ? "Offer ends November 30, 11:59 PM CT"
        : "Start checkout by Dec 31, 11:59 PM CT";

  return (
    <div
      className={
        isDecember
          ? "inline-flex flex-col gap-1.5 rounded-2xl border border-primary/50 bg-foreground/50 px-5 py-3 shadow-[inset_0_0_0_1px_rgba(88,199,201,0.25)] backdrop-blur-sm sm:py-3.5"
          : "inline-flex flex-col gap-1.5 rounded-2xl border border-primary/40 bg-foreground/50 px-5 py-3 backdrop-blur-sm sm:py-3.5"
      }
    >
      {isNewYear ? (
        <>
          <p className="text-sm font-semibold leading-snug text-white sm:text-base">{NEW_YEAR_OFFER_HEADLINE}</p>
          <p className="text-xs text-primary/95">{supportingText}</p>
        </>
      ) : isDecember ? (
        <>
          <p className="text-sm font-semibold leading-snug text-white sm:text-base">{DECEMBER_OFFER_HEADLINE}</p>
          <p className="text-xs text-primary/95">{supportingText}</p>
        </>
      ) : (
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
          <span className="text-2xl leading-none font-bold whitespace-nowrap text-primary sm:text-3xl">
            Up to {offer.percent}% OFF
          </span>
          <span className="flex flex-col leading-tight">
            <span className="text-sm font-semibold text-white">Your First Cleaning</span>
            <span className="text-xs text-white/70">{supportingText}</span>
          </span>
        </div>
      )}

      {countdownText && (
        <p className="text-xs font-medium tabular-nums text-white/85">
          <span aria-hidden="true">
            {offerEndsLabel} · {countdownText}
          </span>
          <span className="sr-only">{deadlineLabel}</span>
        </p>
      )}

      {isDecember || isNewYear ? (
        <p className="text-[11px] leading-snug text-white/65">
          {DECEMBER_OFFER_QUALIFICATION}{" "}
          <Link
            href={FIRST_CLEANING_OFFER_TERMS_HREF}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-sm font-medium text-primary underline underline-offset-2 hover:text-primary/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            See terms
          </Link>
          .
        </p>
      ) : (
        <p className="text-[11px] text-white/60">{MINIMUM_SERVICE_TOTAL_NOTE}</p>
      )}
    </div>
  );
}
