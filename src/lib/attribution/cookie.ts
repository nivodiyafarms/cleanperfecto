import { createHmac, timingSafeEqual } from "node:crypto";
import { ATTRIBUTION_SCHEMA_VERSION, type AttributionCookiePayload, type FirstTouchSignals } from "./types";
import { sanitizeCampaignToken, sanitizeGclid, sanitizeLandingPath, sanitizeReferringDomain } from "./sanitize";

export const ATTRIBUTION_COOKIE_NAME = "cp_ft_attr";
/** 30 days in seconds. */
export const ATTRIBUTION_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

function base64UrlEncode(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function base64UrlDecode(value: string): string {
  return Buffer.from(value, "base64url").toString("utf8");
}

function sign(payloadB64: string, secret: string): string {
  return createHmac("sha256", secret).update(payloadB64, "utf8").digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function serializeAttributionCookie(signals: FirstTouchSignals, secret: string): string {
  const payload: AttributionCookiePayload = {
    v: ATTRIBUTION_SCHEMA_VERSION,
    utmSource: signals.utmSource,
    utmMedium: signals.utmMedium,
    utmCampaign: signals.utmCampaign,
    utmTerm: signals.utmTerm,
    utmContent: signals.utmContent,
    gclid: signals.gclid,
    referringDomain: signals.referringDomain,
    landingPath: signals.landingPath,
    firstVisitAt: signals.firstVisitAt,
  };
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const signature = sign(payloadB64, secret);
  return `${payloadB64}.${signature}`;
}

/**
 * Verifies signature and re-sanitizes fields. Returns null on any failure
 * (tamper, expiry, malformed, PII). Expiry is based on firstVisitAt + 30 days.
 */
export function parseAttributionCookie(
  raw: string | undefined | null,
  secret: string,
  now: Date = new Date()
): FirstTouchSignals | null {
  if (!raw || typeof raw !== "string") return null;
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, signature] = parts;
  if (!payloadB64 || !signature) return null;

  const expected = sign(payloadB64, secret);
  if (!safeEqual(signature, expected)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(base64UrlDecode(payloadB64));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const row = parsed as Record<string, unknown>;
  if (row.v !== ATTRIBUTION_SCHEMA_VERSION) return null;
  if (typeof row.firstVisitAt !== "string") return null;

  const firstVisitAt = new Date(row.firstVisitAt);
  if (Number.isNaN(firstVisitAt.getTime())) return null;
  const ageMs = now.getTime() - firstVisitAt.getTime();
  if (ageMs < 0) return null;
  if (ageMs > ATTRIBUTION_COOKIE_MAX_AGE_SECONDS * 1000) return null;

  return {
    utmSource: sanitizeCampaignToken(typeof row.utmSource === "string" ? row.utmSource : null),
    utmMedium: sanitizeCampaignToken(typeof row.utmMedium === "string" ? row.utmMedium : null),
    utmCampaign: sanitizeCampaignToken(typeof row.utmCampaign === "string" ? row.utmCampaign : null),
    utmTerm: sanitizeCampaignToken(typeof row.utmTerm === "string" ? row.utmTerm : null),
    utmContent: sanitizeCampaignToken(typeof row.utmContent === "string" ? row.utmContent : null),
    gclid: sanitizeGclid(typeof row.gclid === "string" ? row.gclid : null),
    referringDomain: sanitizeReferringDomain(typeof row.referringDomain === "string" ? row.referringDomain : null),
    landingPath: sanitizeLandingPath(typeof row.landingPath === "string" ? row.landingPath : null) ?? "/",
    firstVisitAt: firstVisitAt.toISOString(),
  };
}

export function attributionCookieOptions(isProduction: boolean): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: ATTRIBUTION_COOKIE_MAX_AGE_SECONDS,
  };
}
