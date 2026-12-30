"use server";

import { cookies } from "next/headers";
import {
  ATTRIBUTION_COOKIE_NAME,
  attributionCookieOptions,
  parseAttributionCookie,
  serializeAttributionCookie,
} from "./cookie";
import { readAttributionHmacSecret } from "./hmac-secret";
import { shouldSkipAttributionCapture } from "./paths";
import { buildFirstTouchSignals } from "./sanitize";
import type { AttributionCaptureInput } from "./types";

export type CaptureAttributionResult = { ok: true; status: "set" | "kept" | "skipped" } | { ok: false };

/**
 * First-touch only: if a valid attribution cookie already exists within the
 * 30-day window, keep it. Otherwise sanitize the browser signals and set a
 * signed HttpOnly cookie. Failures are swallowed — never surface to the UI.
 */
export async function captureFirstTouchAttribution(input: AttributionCaptureInput): Promise<CaptureAttributionResult> {
  try {
    if (!input || typeof input.pathname !== "string") {
      return { ok: true, status: "skipped" };
    }
    if (shouldSkipAttributionCapture(input.pathname)) {
      return { ok: true, status: "skipped" };
    }

    const secret = readAttributionHmacSecret();
    if (!secret) {
      return { ok: true, status: "skipped" };
    }

    const jar = await cookies();
    const existing = parseAttributionCookie(jar.get(ATTRIBUTION_COOKIE_NAME)?.value, secret);
    if (existing) {
      return { ok: true, status: "kept" };
    }

    const signals = buildFirstTouchSignals({
      pathname: input.pathname,
      search: typeof input.search === "string" ? input.search : "",
      referrer: typeof input.referrer === "string" ? input.referrer : "",
    });

    const value = serializeAttributionCookie(signals, secret);
    const isProduction = process.env.APP_ENV === "production" || process.env.NODE_ENV === "production";
    jar.set(ATTRIBUTION_COOKIE_NAME, value, attributionCookieOptions(isProduction));
    return { ok: true, status: "set" };
  } catch (err) {
    console.error(
      `[attribution] capture failed; message=${err instanceof Error ? err.message : "unknown"}`
    );
    return { ok: false };
  }
}
