import { getPublishedLocations } from "@/lib/locations/locations";

/**
 * Exact public marketing routes that may be stored as first-touch landingPath.
 * City pages are derived from published location slugs so unpublished
 * directory-only cities are never accepted.
 */
const STATIC_PUBLIC_LANDING_PATHS = new Set([
  "/",
  "/locations",
  "/quote",
  "/add-ons",
  "/rewards",
  "/privacy",
  "/terms",
]);

export function listAllowedLandingPaths(): string[] {
  const cityPaths = getPublishedLocations().map((location) => `/locations/${location.slug}`);
  return [...STATIC_PUBLIC_LANDING_PATHS, ...cityPaths].sort();
}

export function isAllowedLandingPath(pathname: string): boolean {
  if (STATIC_PUBLIC_LANDING_PATHS.has(pathname)) return true;
  if (!pathname.startsWith("/locations/")) return false;
  const slug = pathname.slice("/locations/".length);
  if (!slug || slug.includes("/")) return false;
  return getPublishedLocations().some((location) => location.slug === slug);
}
