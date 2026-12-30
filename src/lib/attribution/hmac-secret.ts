import "server-only";

import { RATE_LIMIT_HMAC_SECRET_MIN_LENGTH, readRateLimitHmacSecret } from "@/lib/security/rate-limit-hmac-secret";

export const ATTRIBUTION_HMAC_SECRET_MIN_LENGTH = RATE_LIMIT_HMAC_SECRET_MIN_LENGTH;

/**
 * Secret used to sign the first-touch attribution cookie.
 * Prefers ATTRIBUTION_HMAC_SECRET; falls back to RATE_LIMIT_HMAC_SECRET so
 * environments that already have the rate-limit secret can capture without a
 * new variable. Missing/short secrets return null — callers must skip
 * capture/read silently (never block quotes or bookings).
 */
export function readAttributionHmacSecret(
  attributionRaw: string | undefined = process.env.ATTRIBUTION_HMAC_SECRET,
  rateLimitRaw: string | undefined = process.env.RATE_LIMIT_HMAC_SECRET
): string | null {
  if (typeof attributionRaw === "string") {
    const secret = attributionRaw.trim();
    if (secret.length >= ATTRIBUTION_HMAC_SECRET_MIN_LENGTH) return secret;
  }
  return readRateLimitHmacSecret(rateLimitRaw);
}
