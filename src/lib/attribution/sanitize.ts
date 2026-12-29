import { isAllowedLandingPath } from "./landing-paths";
import type { AttributionCaptureInput, FirstTouchSignals } from "./types";

const MAX_FIELD_LENGTH = 120;
const MAX_LANDING_PATH_LENGTH = 200;
const MAX_GCLID_LENGTH = 150;

/** UTM / campaign tokens: letters, digits, dash, underscore, period, colon. */
const SAFE_TOKEN = /^[a-zA-Z0-9._:-]+$/;
/**
 * Google click id: base64url-ish. Consecutive digits are normal in gclid and
 * must not be rejected as phone-like PII.
 */
const SAFE_GCLID = /^[A-Za-z0-9_-]+$/;
/** Hostname only. */
const SAFE_DOMAIN = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;
/** Path: starts with /, no query/hash, no .. segments. */
const SAFE_PATH = /^\/(?:[a-zA-Z0-9._~!$&'()*+,;=:@%/-]*)$/;

const EMAIL_LIKE = /@/;
const PHONE_LIKE = /\+?\d[\d\s().-]{6,}\d/;
const PII_HINT =
  /\b(email|e-mail|phone|mobile|address|ssn|password|passwd|credit.?card|card.?number)\b/i;

/**
 * Decode percent-encoding once so encoded PII (e.g. %40 for @) cannot bypass
 * allowlists. Invalid sequences fall back to the original string.
 */
export function decodeOnce(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    return value;
  }
}

function looksLikePii(value: string, options: { treatDigitRunsAsPhone?: boolean } = {}): boolean {
  const treatDigitRunsAsPhone = options.treatDigitRunsAsPhone ?? true;
  const decoded = decodeOnce(value);
  if (EMAIL_LIKE.test(value) || EMAIL_LIKE.test(decoded)) return true;
  if (PII_HINT.test(value) || PII_HINT.test(decoded)) return true;
  if (treatDigitRunsAsPhone && (PHONE_LIKE.test(value) || PHONE_LIKE.test(decoded))) return true;
  // Encoded @ / common PII separators still present after a failed full decode.
  if (/%40/i.test(value) || /%2[bB]1?\d/.test(value)) return true;
  return false;
}

/** Returns a sanitized token or null when empty, too long, unsafe, or PII-like. */
export function sanitizeCampaignToken(raw: string | null | undefined, maxLength = MAX_FIELD_LENGTH): string | null {
  if (raw == null) return null;
  // Never keep raw query-string shape; only the already-extracted param value.
  const trimmed = decodeOnce(raw.trim());
  if (trimmed.length === 0 || trimmed.length > maxLength) return null;
  // Reject query-string fragments; only a single campaign token is stored.
  if (trimmed.includes("?") || trimmed.includes("&") || trimmed.includes("=")) return null;
  if (!SAFE_TOKEN.test(trimmed)) return null;
  if (looksLikePii(trimmed)) return null;
  return trimmed.toLowerCase();
}

/**
 * Sanitize a Google Ads click id. Digit runs are allowed — gclid values
 * routinely contain consecutive digits and must not be treated as phone PII.
 */
export function sanitizeGclid(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = decodeOnce(raw.trim());
  if (trimmed.length === 0 || trimmed.length > MAX_GCLID_LENGTH) return null;
  if (!SAFE_GCLID.test(trimmed)) return null;
  // Email / keyword PII only — never phone-digit heuristics.
  if (looksLikePii(trimmed, { treatDigitRunsAsPhone: false })) return null;
  return trimmed;
}

/**
 * Extracts hostname only from a full referrer URL (or bare host).
 * Rejects empty, localhost, and our own site domains.
 */
export function sanitizeReferringDomain(
  referrer: string | null | undefined,
  ownHostnames: string[] = ["cleanperfecto.com", "www.cleanperfecto.com", "localhost"]
): string | null {
  if (referrer == null) return null;
  const trimmed = referrer.trim();
  if (trimmed.length === 0 || trimmed.length > 500) return null;

  let hostname: string;
  try {
    if (trimmed.includes("://")) {
      hostname = new URL(trimmed).hostname;
    } else if (trimmed.startsWith("//")) {
      hostname = new URL(`https:${trimmed}`).hostname;
    } else {
      // Bare host — no path allowed in this branch for safety.
      const withoutPath = trimmed.split("/")[0]?.split("?")[0] ?? "";
      hostname = withoutPath;
    }
  } catch {
    return null;
  }

  hostname = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (hostname.length === 0 || hostname.length > MAX_FIELD_LENGTH) return null;
  if (!SAFE_DOMAIN.test(hostname)) return null;
  if (ownHostnames.some((own) => hostname === own || hostname.endsWith(`.${own.replace(/^www\./, "")}`))) {
    return null;
  }
  // Never store an IP as a "referring domain".
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(":")) return null;
  return hostname;
}

/**
 * Allowlisted public landing path only. Query/hash are stripped and never
 * stored. Unknown, private, encoded-PII, or non-allowlisted paths return null
 * (caller falls back to "/").
 */
export function sanitizeLandingPath(pathname: string | null | undefined): string | null {
  if (pathname == null) return null;
  let path = pathname.trim();
  // Strip query/hash if a caller accidentally included them — never store them.
  path = path.split("?")[0]?.split("#")[0] ?? "";
  if (path.length === 0) path = "/";
  if (!path.startsWith("/")) return null;
  if (path.length > MAX_LANDING_PATH_LENGTH) return null;
  if (path.includes("..")) return null;
  if (!SAFE_PATH.test(path)) return null;
  // Collapse duplicate slashes except leading; drop trailing slash (except root).
  path = path.replace(/\/{2,}/g, "/");
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);

  const decoded = decodeOnce(path);
  if (looksLikePii(path) || looksLikePii(decoded)) return null;
  // Reject percent-encoded path segments that are not plain public routes.
  if (/%[0-9a-fA-F]{2}/.test(path) && decoded !== path) {
    // Only accept if the decoded form is still an allowlisted path.
    if (!isAllowedLandingPath(decoded)) return null;
    path = decoded;
  }

  if (!isAllowedLandingPath(path)) return null;
  return path;
}

function readSearchParam(search: string, key: string): string | null {
  try {
    // URLSearchParams already percent-decodes values; we never persist `search`.
    const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    return params.get(key);
  } catch {
    return null;
  }
}

/**
 * Builds sanitized first-touch signals from untrusted browser input.
 * Campaign params are taken individually — the raw query string is never stored.
 * Disallowed landing paths fall back to "/" so capture can still record UTMs.
 */
export function buildFirstTouchSignals(
  input: AttributionCaptureInput,
  now: Date = new Date()
): FirstTouchSignals {
  return {
    utmSource: sanitizeCampaignToken(readSearchParam(input.search, "utm_source")),
    utmMedium: sanitizeCampaignToken(readSearchParam(input.search, "utm_medium")),
    utmCampaign: sanitizeCampaignToken(readSearchParam(input.search, "utm_campaign")),
    utmTerm: sanitizeCampaignToken(readSearchParam(input.search, "utm_term")),
    utmContent: sanitizeCampaignToken(readSearchParam(input.search, "utm_content")),
    gclid: sanitizeGclid(readSearchParam(input.search, "gclid")),
    referringDomain: sanitizeReferringDomain(input.referrer),
    landingPath: sanitizeLandingPath(input.pathname) ?? "/",
    firstVisitAt: now.toISOString(),
  };
}
