import type { MetadataRoute } from "next";
import { getPublishedLocations } from "@/lib/locations/locations";
import { canonicalUrl } from "@/lib/seo/site-url";

export default function sitemap(): MetadataRoute.Sitemap {
  const staticRoutes: { path: string; changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"]; priority: number }[] = [
    { path: "/", changeFrequency: "weekly", priority: 1.0 },
    { path: "/locations", changeFrequency: "weekly", priority: 0.9 },
    { path: "/quote", changeFrequency: "weekly", priority: 0.9 },
    { path: "/add-ons", changeFrequency: "monthly", priority: 0.7 },
    { path: "/rewards", changeFrequency: "monthly", priority: 0.7 },
    { path: "/privacy", changeFrequency: "yearly", priority: 0.3 },
    { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
  ];

  const locationEntries: MetadataRoute.Sitemap = getPublishedLocations().map((location) => ({
    url: canonicalUrl(`/locations/${location.slug}`),
    changeFrequency: "weekly",
    priority: 0.85,
  }));

  return [
    ...staticRoutes.map((route) => ({
      url: canonicalUrl(route.path),
      changeFrequency: route.changeFrequency,
      priority: route.priority,
    })),
    ...locationEntries,
  ];
}
