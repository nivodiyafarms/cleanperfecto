"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { captureFirstTouchAttribution } from "@/lib/attribution/capture-action";
import { shouldSkipAttributionCapture } from "@/lib/attribution/paths";

/**
 * Invisible client helper mounted in the root layout. On public pages it
 * reports first-touch UTM / gclid / referring domain / landing path to a
 * server action that sets a signed HttpOnly cookie. Never renders UI and
 * never blocks navigation when capture fails.
 */
export default function AttributionCapture() {
  const pathname = usePathname() ?? "/";
  const searchParams = useSearchParams();

  useEffect(() => {
    if (shouldSkipAttributionCapture(pathname)) return;

    const search = searchParams?.toString() ? `?${searchParams.toString()}` : "";
    const referrer = typeof document !== "undefined" ? document.referrer : "";

    void captureFirstTouchAttribution({ pathname, search, referrer }).catch(() => {
      // Tracking must never affect the customer experience.
    });
  }, [pathname, searchParams]);

  return null;
}
