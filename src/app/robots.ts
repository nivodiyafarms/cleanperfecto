import type { MetadataRoute } from "next";
import { canonicalUrl, isProductionIndexable } from "@/lib/seo/site-url";

export function buildRobotsRules(
  env: Record<string, string | undefined> = process.env
): MetadataRoute.Robots {
  if (!isProductionIndexable(env)) {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
      },
    };
  }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin",
        "/admin/",
        "/api/",
        "/booking/",
        "/my",
        "/my/",
        "/pay/",
        "/agreed-quote/",
        "/account/",
      ],
    },
    sitemap: canonicalUrl("/sitemap.xml"),
  };
}

export default function robots(): MetadataRoute.Robots {
  return buildRobotsRules();
}
