"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  FIRST_CLEANING_OFFER_TERMS_HREF,
  getActiveOfferContent,
  offerPopupStorageKey,
  type OfferPopupContent,
} from "@/lib/offers/offer-popup";

interface OfferPopupProps {
  /** Quote page link; city pages pass "/quote?city=..." so the city is kept. */
  quoteHref?: string;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Offer popup shown once per browser session on public landing pages,
 * only while a first-cleaning offer is active. The active offer is checked
 * in the browser, so cached pages never show an offer that has ended.
 */
export default function OfferPopup({ quoteHref = "/quote" }: OfferPopupProps) {
  const [content, setContent] = useState<OfferPopupContent | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const active = getActiveOfferContent(new Date());
    if (!active) return;
    const key = offerPopupStorageKey(active.offerVersion);
    try {
      if (window.sessionStorage.getItem(key)) return;
    } catch {
      // Storage blocked: still show the popup for this page view.
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Defer opening until after hydration and the first paint. Mark it seen
    // only once it is actually shown.
    const timer = window.setTimeout(() => {
      try {
        window.sessionStorage.setItem(key, "1");
      } catch {
        // Ignore storage errors.
      }
      setContent(active);
    }, 400);
    return () => window.clearTimeout(timer);
  }, []);

  const close = useCallback(() => {
    setContent(null);
    const previous = previousFocusRef.current;
    if (previous && document.contains(previous)) {
      previous.focus();
    }
  }, []);

  useEffect(() => {
    if (!content) return;
    closeButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      if (event.shiftKey && (current === first || !dialogRef.current.contains(current))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || !dialogRef.current.contains(current))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [content, close]);

  if (!content) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-[#17233c]/60 p-3 backdrop-blur-[2px] sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      data-testid="offer-popup-backdrop"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="relative w-full max-w-[420px] overflow-hidden rounded-[20px] bg-white shadow-[0_24px_60px_rgba(23,35,60,0.35)]"
      >
        <div className="bg-[#133c40] px-5 pb-6 pt-5 text-white sm:px-7 sm:pt-6">
          <button
            ref={closeButtonRef}
            type="button"
            onClick={close}
            aria-label="Close offer"
            className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58c7c9]"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <p className="pr-12 text-xs font-semibold uppercase tracking-[0.12em] text-[#58c7c9]">
            {content.eyebrow}
          </p>
          <h2 id={titleId} className="mt-3 pr-8 text-[22px] font-semibold leading-snug tracking-tight sm:text-2xl">
            {content.headline}
          </h2>
          <p className="mt-3 inline-flex rounded-full border border-[#58c7c9]/50 px-3 py-1 text-xs font-medium text-white/90">
            {content.endsLabel}
          </p>
        </div>

        <div className="px-5 pb-5 pt-4 sm:px-7 sm:pb-6">
          <p id={descriptionId} className="text-sm leading-relaxed text-[#506077]">
            {content.qualification}{" "}
            <Link
              href={FIRST_CLEANING_OFFER_TERMS_HREF}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[#17696b] underline underline-offset-2"
            >
              See terms
            </Link>
          </p>
          <Link
            href={quoteHref}
            onClick={close}
            className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-[10px] bg-[#58c7c9] px-5 py-3 text-base font-semibold text-[#17233c] transition-colors hover:bg-[#46b6b8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#133c40]"
          >
            {content.ctaLabel}
          </Link>
          <button
            type="button"
            onClick={close}
            className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-[10px] px-5 text-sm font-medium text-[#506077] transition-colors hover:text-[#17233c]"
          >
            No thanks
          </button>
        </div>
      </div>
    </div>
  );
}
