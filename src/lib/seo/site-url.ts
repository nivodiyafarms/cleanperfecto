import type { Metadata } from "next";

export const SITE_URL = "https://www.cleanperfecto.com" as const;

export function canonicalUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return normalized === "/" ? SITE_URL : `${SITE_URL}${normalized}`;
}

/**
 * Only Vercel production (or a non-Vercel production runtime where VERCEL_ENV
 * is unset) should be indexable. Preview and development deployments emit
 * noindex/nofollow and Disallow: / in robots.txt.
 */
export function isProductionIndexable(
  env: Record<string, string | undefined> = process.env
): boolean {
  const vercelEnv = env.VERCEL_ENV;
  if (!vercelEnv) return true;
  return vercelEnv === "production";
}

export function getRobotsMetadata(
  env: Record<string, string | undefined> = process.env
): Metadata["robots"] {
  if (!isProductionIndexable(env)) {
    return { index: false, follow: false };
  }
  return { index: true, follow: true };
}
