import { getSiteUrl } from "@/lib/booking/site-url";

/**
 * The origin of the CURRENT request (Preview, production, or localhost),
 * validated: only an http:/https: origin is accepted, and it is returned
 * without a trailing slash. Falls back to getSiteUrl() only when the
 * request origin is missing or invalid. Used by the optional add-card route
 * so its redirects and Stripe return URLs stay on the host the customer is
 * actually browsing, instead of getSiteUrl()'s localhost fallback when
 * NEXT_PUBLIC_SITE_URL is unset (e.g. on a Preview deployment).
 */
export function resolveRequestOrigin(requestOrigin: string | null | undefined): string {
  if (requestOrigin) {
    try {
      const url = new URL(requestOrigin);
      if ((url.protocol === "http:" || url.protocol === "https:") && url.host) {
        return url.origin.replace(/\/$/, "");
      }
    } catch {
      // fall through to the configured site URL
    }
  }
  return getSiteUrl().replace(/\/$/, "");
}
