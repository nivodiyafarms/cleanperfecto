import "server-only";

import { cookies } from "next/headers";
import { buildAttributionRecord } from "./build-attribution-record";
import { ATTRIBUTION_COOKIE_NAME, parseAttributionCookie } from "./cookie";
import { readAttributionHmacSecret } from "./hmac-secret";
import type { AttributionRecord } from "./types";

/**
 * Reads and verifies the first-touch attribution cookie for quote/booking
 * persistence. Never throws to the caller — any failure returns null so
 * quoting and booking continue without attribution.
 */
export async function readAttributionFromCookie(now: Date = new Date()): Promise<AttributionRecord | null> {
  try {
    const secret = readAttributionHmacSecret();
    if (!secret) return null;
    const jar = await cookies();
    const raw = jar.get(ATTRIBUTION_COOKIE_NAME)?.value;
    const signals = parseAttributionCookie(raw, secret, now);
    if (!signals) return null;
    return buildAttributionRecord(signals);
  } catch (err) {
    console.error(
      `[attribution] cookie read failed; message=${err instanceof Error ? err.message : "unknown"}`
    );
    return null;
  }
}
