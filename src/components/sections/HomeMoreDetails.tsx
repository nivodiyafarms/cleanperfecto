"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Expandable area that holds the homepage's extra content after the main flow.
 * Opens automatically when the URL hash points at content inside it
 * (for example the nav link /#specializations), including on hash changes.
 * suppressHydrationWarning: the browser may auto-expand <details> for a URL
 * fragment before React hydrates, which is expected and harmless here.
 */
export default function HomeMoreDetails({ children }: { children: ReactNode }) {
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const openForHash = () => {
      const hash = window.location.hash.slice(1);
      const details = detailsRef.current;
      if (!hash || !details) return;
      let target: HTMLElement | null = null;
      try {
        target = document.getElementById(decodeURIComponent(hash));
      } catch {
        target = document.getElementById(hash);
      }
      if (target && details.contains(target)) {
        details.open = true;
        requestAnimationFrame(() => target?.scrollIntoView({ block: "start" }));
      }
    };
    openForHash();
    window.addEventListener("hashchange", openForHash);
    return () => window.removeEventListener("hashchange", openForHash);
  }, []);

  return (
    <details ref={detailsRef} suppressHydrationWarning className="group rounded-[18px] border border-border bg-background-alt/60">
      {children}
    </details>
  );
}
