import type { AttributionCaptureInput, FirstTouchSignals } from "./types";

const MAX_FIELD_LENGTH = 120;
const MAX_LANDING_PATH_LENGTH = 200;
const MAX_GCLID_LENGTH = 150;

/** UTM / campaign tokens: letters, digits, dash, underscore, period, colon. */
const SAFE_TOKEN = /^[a-zA-Z0-9._:-]+$/;
/** Google click id: typically base64url-ish. */
const SAFE_GCLID = /^[a-zA-Z0-9._-]+$/;
/** Hostname only. */
const SAFE_DOMAIN = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;
/** Path: starts with /, no query/hash, no .. segments. */
const SAFE_PATH = /^\/(?:[a-zA-Z0-9._~!$&'()*+,;=:@%/-]*)$/;

const EMAIL_LIKE = /@/;
const PHONE_LIKE = /\+?\d[\d\s().-]{6,}\d/;
const PII_HINT =
  /\b(email|e-mail|phone|mobile|address|ssn|password|passwd|credit.?card|card.?number)\b/i;

function looksLikePii(value: string): boolean {
  if (EMAIL_LIKE.test(value)) return true;
  if (PHONE_LIKE.test(value)) return true;
  if (PII_HINT.test(value)) return true;
  return false;
}

/** Returns a sanitized token or null when empty, too long, unsafe, or PII-like. */
export function sanitizeCampaignToken(raw: string | null | undefined, maxLength = MAX_FIELD_LENGTH): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) return null;
  if (!SAFE_TOKEN.test(trimmed)) return null;
  if (looksLikePii(trimmed)) return null;
  return trimmed.toLowerCase();
}

export function sanitizeGclid(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_GCLID_LENGTH) return null;
  if (!SAFE_GCLID.test(trimmed)) return null;
  if (looksLikePii(trimmed)) return null;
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

export function sanitizeLandingPath(pathname: string | null | undefined): string | null {
  if (pathname == null) return null;
  let path = pathname.trim();
  // Strip query/hash if a caller accidentally included them.
  path = path.split("?")[0]?.split("#")[0] ?? "";
  if (path.length === 0) path = "/";
  if (!path.startsWith("/")) return null;
  if (path.length > MAX_LANDING_PATH_LENGTH) return null;
  if (path.includes("..")) return null;
  if (!SAFE_PATH.test(path)) return null;
  if (looksLikePii(path)) return null;
  // Collapse duplicate slashes except leading.
  path = path.replace(/\/{2,}/g, "/");
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path;
}

function readSearchParam(search: string, key: string): string | null {
  try {
    const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    return params.get(key);
  } catch {
    return null;
  }
}

/**
 * Builds sanitized first-touch signals from untrusted browser input.
 * Returns null when nothing usable was captured (caller may still record
 * a direct/unknown touch with landing path + timestamp).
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
