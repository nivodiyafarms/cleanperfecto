"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  FACEBOOK_URL,
  REAL_RESULTS,
  REAL_RESULTS_HEADING,
  TIKTOK_URL,
  pickActiveIndex,
} from "@/lib/landing/real-results";

/**
 * "Real homes. Real results." — short, silent before/after clips of real jobs.
 * - Video src is attached only once a card is near the viewport.
 * - Only the single most-visible card plays; others pause. Pauses when the tab is hidden.
 * - A manual pause is respected until the user presses play again.
 * - prefers-reduced-motion: poster only, tap to play. Autoplay failure falls back to tap-to-play.
 */
export default function RealResultsSection({ variant = "default" }: { variant?: "default" | "reference" } = {}) {
  const reference = variant === "reference";
  const count = REAL_RESULTS.length;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const ratiosRef = useRef<number[]>(Array(count).fill(0));
  const userPausedRef = useRef<boolean[]>(Array(count).fill(false));

  const [loaded, setLoaded] = useState<boolean[]>(() => Array(count).fill(false));
  const [playing, setPlaying] = useState<boolean[]>(() => Array(count).fill(false));
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [current, setCurrent] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [tabHidden, setTabHidden] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener("change", update);
    const onVis = () => setTabHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => {
      mq.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  // Lazy-attach sources when a card gets near the viewport.
  useEffect(() => {
    const near = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const i = Number((e.target as HTMLElement).dataset.index);
          setLoaded((prev) => (prev[i] ? prev : prev.map((v, k) => (k === i ? true : v))));
        }
      },
      { rootMargin: "300px" },
    );
    const visible = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const i = Number((e.target as HTMLElement).dataset.index);
          ratiosRef.current[i] = e.isIntersecting ? e.intersectionRatio : 0;
        }
        setActiveIndex(pickActiveIndex(ratiosRef.current));
      },
      { threshold: [0, 0.25, 0.6, 0.8, 1] },
    );
    for (const el of cardRefs.current) {
      if (el) {
        near.observe(el);
        visible.observe(el);
      }
    }
    return () => {
      near.disconnect();
      visible.disconnect();
    };
  }, []);

  // Track which card is centered in the mobile scroller for "1 of 3".
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const onScroll = () => {
      const first = cardRefs.current[0];
      if (!first) return;
      const step = first.offsetWidth + 16;
      setCurrent(Math.max(0, Math.min(count - 1, Math.round(scroller.scrollLeft / step))));
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [count]);

  // Play the active card only; pause all others.
  useEffect(() => {
    videoRefs.current.forEach((v, i) => {
      if (!v) return;
      const shouldAutoplay =
        i === activeIndex && !tabHidden && !reducedMotion && !autoplayBlocked && !userPausedRef.current[i] && loaded[i];
      if (shouldAutoplay) {
        v.play().catch(() => setAutoplayBlocked(true));
      } else if (!v.paused && (i !== activeIndex || tabHidden)) {
        v.pause();
      } else if (!v.paused && (reducedMotion || autoplayBlocked) && i !== activeIndex) {
        v.pause();
      }
    });
  }, [activeIndex, tabHidden, reducedMotion, autoplayBlocked, loaded]);

  const togglePlay = useCallback((i: number) => {
    setLoaded((prev) => (prev[i] ? prev : prev.map((v, k) => (k === i ? true : v))));
    const v = videoRefs.current[i];
    if (!v) return;
    if (v.paused) {
      userPausedRef.current[i] = false;
      videoRefs.current.forEach((o, k) => {
        if (o && k !== i && !o.paused) o.pause();
      });
      // Source may have just been attached; wait a frame.
      requestAnimationFrame(() => {
        videoRefs.current[i]?.play().catch(() => undefined);
      });
    } else {
      userPausedRef.current[i] = true;
      v.pause();
    }
  }, []);

  const goTo = (i: number) => {
    const target = Math.max(0, Math.min(count - 1, i));
    const card = cardRefs.current[target];
    const scroller = scrollerRef.current;
    if (card && scroller) {
      scroller.scrollTo({ left: card.offsetLeft - scroller.offsetLeft, behavior: reducedMotion ? "auto" : "smooth" });
    }
  };

  const setPlayingAt = (i: number, value: boolean) =>
    setPlaying((prev) => (prev[i] === value ? prev : prev.map((p, k) => (k === i ? value : p))));

  return (
    <section
      id="real-results"
      aria-labelledby="real-results-heading"
      className={
        reference
          ? "scroll-mt-28 bg-background-alt px-4 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20"
          : "bg-background px-6 pt-10 pb-0 sm:pt-12 lg:px-8 lg:pt-14"
      }
    >
      <div
        className={
          reference
            ? "mx-auto grid max-w-[1190px] grid-cols-1 gap-8 lg:grid-cols-[minmax(0,0.62fr)_minmax(0,1.38fr)] lg:items-center lg:gap-10"
            : "mx-auto max-w-7xl"
        }
      >
        {reference ? (
          <div className="min-w-0">
            <h2
              id="real-results-heading"
              className="text-[2rem] leading-[1.08] font-bold tracking-[-0.025em] text-foreground sm:text-[2.6rem] lg:text-[3rem]"
            >
              Cleaning you can actually see.
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-[#506077] sm:text-base">
              See real cleaning results from CleanPerfecto&apos;s DFW jobs: stovetops, shower glass and bathtub detailing.
            </p>
            <a
              href="#real-results-videos"
              className="mt-3 inline-flex min-h-11 items-center text-[15px] font-semibold text-[#17696b] underline underline-offset-4 transition-colors hover:text-foreground"
            >
              Watch the before-and-after videos
            </a>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl text-center">
            <h2 id="real-results-heading" className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {REAL_RESULTS_HEADING}
            </h2>
            <p className="mt-4 text-lg text-muted">Before and after clips from real jobs by our team.</p>
          </div>
        )}

        <div className={reference ? "min-w-0" : undefined}>
        <div
          ref={scrollerRef}
          id={reference ? "real-results-videos" : undefined}
          className={
            reference
              ? "-mx-4 flex scroll-mt-32 snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 [scrollbar-width:none] sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:scroll-px-0 lg:px-0 [&::-webkit-scrollbar]:hidden"
              : "-mx-6 mt-8 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-px-6 px-6 pb-2 [scrollbar-width:none] md:mx-auto md:grid md:max-w-5xl md:grid-cols-3 md:gap-6 md:overflow-visible md:px-0 lg:mt-10 lg:max-w-7xl lg:grid-cols-6 lg:gap-4"
          }
          aria-roledescription="carousel"
          aria-label="Before and after videos"
        >
          {REAL_RESULTS.map((item, i) => (
            <div
              key={item.id}
              ref={(el) => {
                cardRefs.current[i] = el;
              }}
              data-index={i}
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${count}: ${item.caption}`}
              className={
                reference
                  ? "w-[min(62vw,240px)] shrink-0 snap-start sm:w-[220px] lg:w-[calc((100%-1.5rem)/3)]"
                  : "w-[min(72vw,calc(60svh*9/16))] shrink-0 snap-start md:w-auto"
              }
            >
              <div
                className={
                  reference
                    ? "relative aspect-[9/16] w-full overflow-hidden rounded-[14px] bg-foreground/10"
                    : "relative aspect-[9/16] w-full overflow-hidden rounded-2xl bg-foreground/10 shadow-sm"
                }
              >
                <video
                  ref={(el) => {
                    videoRefs.current[i] = el;
                  }}
                  className="absolute inset-0 h-full w-full object-cover"
                  src={loaded[i] ? item.src : undefined}
                  poster={item.poster}
                  width={720}
                  height={1280}
                  muted
                  playsInline
                  loop
                  preload="none"
                  aria-label={`${item.caption} before and after video`}
                  onPlay={() => setPlayingAt(i, true)}
                  onPause={() => setPlayingAt(i, false)}
                  onClick={() => togglePlay(i)}
                />
                {!playing[i] && !reference && (
                  <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1 text-xs font-medium text-white">
                    Watch before &amp; after
                  </span>
                )}
                {reference && (
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-[#133c40]/90 px-3 py-2.5 pr-14 text-[13px] leading-snug font-semibold text-white">
                    {item.caption.split(" · ")[0]}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => togglePlay(i)}
                  aria-label={`${playing[i] ? "Pause" : "Play"} video: ${item.caption}`}
                  className="absolute bottom-3 right-3 inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  {playing[i] ? (
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
                      <rect x="6" y="5" width="4" height="14" rx="1" />
                      <rect x="14" y="5" width="4" height="14" rx="1" />
                    </svg>
                  ) : (
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
                      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
                    </svg>
                  )}
                </button>
              </div>
              {!reference && (
                <p className="mt-3 text-center text-sm font-medium text-foreground">{item.caption}</p>
              )}
            </div>
          ))}
        </div>

        <div className={reference ? "mt-4 flex items-center justify-center gap-4 lg:justify-start" : "mt-4 flex items-center justify-center gap-4 md:hidden"}>
          <button
            type="button"
            onClick={() => goTo(current - 1)}
            disabled={current === 0}
            aria-label="Previous video"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-foreground/20 text-foreground disabled:opacity-40"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <span className="text-sm text-muted" aria-live="polite">
            {current + 1} of {count}
          </span>
          <button
            type="button"
            onClick={() => goTo(current + 1)}
            disabled={current === count - 1}
            aria-label="Next video"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-foreground/20 text-foreground disabled:opacity-40"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        </div>

        <div className={reference ? "mt-5 flex lg:justify-start" : "mt-8 flex justify-center"}>
          <p
            className={
              reference
                ? "flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[15px] text-foreground"
                : "flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-center text-lg text-foreground"
            }
          >
            <span>Check more videos on</span>
            <a
              href={TIKTOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 font-medium text-foreground underline underline-offset-4 hover:text-muted"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="currentColor"><path d="M19.6 6.7a4.8 4.8 0 0 1-3.8-4.2V2h-3.4v13.6a2.9 2.9 0 1 1-2-2.7V9.4a6.3 6.3 0 1 0 5.4 6.2V8.7a8.2 8.2 0 0 0 4.8 1.5V6.8l-1-.1Z" /></svg>
              <span>TikTok</span>
            </a>
            <span>and</span>
            <a
              href={FACEBOOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 font-medium text-foreground underline underline-offset-4 hover:text-muted"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="#1877F2"><path d="M24 12a12 12 0 1 0-13.9 11.9v-8.4h-3V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12Z" /></svg>
              <span>Facebook</span>
            </a>
          </p>
        </div>
        </div>
      </div>
    </section>
  );
}
