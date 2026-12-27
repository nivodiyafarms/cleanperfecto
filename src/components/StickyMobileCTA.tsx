"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { SITE_CONTACT } from "@/lib/site-contact";

interface StickyMobileCTAProps {
  /** Destination for the primary quote button (e.g. "/quote?city=Lewisville"). */
  href?: string;
  /** Button text for the primary quote button. */
  label?: string;
  /** Show a quick Call/Text button alongside the primary quote button on mobile. */
  showCallButton?: boolean;
}

export default function StickyMobileCTA({
  href = "/quote",
  label = "Get My Cleaning Quote",
  showCallButton = false,
}: StickyMobileCTAProps) {
  const [hidden, setHidden] = useState(false);
  const intersectingTargets = useRef(new Set<Element>());

  useEffect(() => {
    const targets = [document.getElementById("quote"), document.querySelector("footer")].filter(
      (el): el is HTMLElement => el !== null
    );
    if (targets.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            intersectingTargets.current.add(entry.target);
          } else {
            intersectingTargets.current.delete(entry.target);
          }
        }
        setHidden(intersectingTargets.current.size > 0);
      },
      { rootMargin: "0px 0px -10% 0px" }
    );

    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, []);

  return (
    <div
      aria-hidden={hidden}
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-border bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm transition-transform duration-300 md:hidden ${
        hidden ? "pointer-events-none translate-y-full" : "translate-y-0"
      }`}
    >
      <div className="mx-auto flex max-w-lg items-center gap-2.5">
        <Link
          href={href}
          tabIndex={hidden ? -1 : undefined}
          className="flex min-h-12 flex-1 items-center justify-center rounded-full bg-primary px-5 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-secondary"
        >
          {label}
        </Link>
        {showCallButton && (
          <a
            href={SITE_CONTACT.phoneHref}
            tabIndex={hidden ? -1 : undefined}
            aria-label={`Call or text CleanPerfecto at ${SITE_CONTACT.phoneDisplay}`}
            className="flex min-h-12 shrink-0 items-center justify-center rounded-full border border-border bg-background-alt px-4 py-3 text-sm font-semibold text-foreground transition-colors hover:border-primary"
          >
            Call
          </a>
        )}
      </div>
    </div>
  );
}
