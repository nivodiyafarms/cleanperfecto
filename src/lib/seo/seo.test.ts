import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import { buildRobotsRules } from "@/app/robots";
import { getDirectoryOnlyLocations, getPublishedLocationBySlug, getPublishedLocations } from "@/lib/locations/locations";
import { getRobotsMetadata, isProductionIndexable, SITE_URL } from "@/lib/seo/site-url";
import {
  buildHomepageJsonLd,
  buildLocationPageJsonLd,
  buildLocationsHubJsonLd,
  BUSINESS_ENTITY_ID,
} from "@/lib/seo/structured-data";

describe("sitemap.ts", () => {
  it("includes homepage, /locations, /quote, and all 12 published city pages", () => {
    const entries = sitemap();
    const urls = entries.map((e) => e.url);

    expect(urls).toContain(SITE_URL);
    expect(urls).toContain(`${SITE_URL}/locations`);
    expect(urls).toContain(`${SITE_URL}/quote`);

    for (const city of getPublishedLocations()) {
      expect(urls).toContain(`${SITE_URL}/locations/${city.slug}`);
    }
  });

  it("excludes unpublished cities and private/admin/booking routes", () => {
    const urls = sitemap().map((e) => e.url);

    for (const unpublished of getDirectoryOnlyLocations()) {
      expect(urls).not.toContain(`${SITE_URL}/locations/${unpublished.slug}`);
    }

    for (const url of urls) {
      expect(url).not.toMatch(/\/(admin|api|booking|my|pay|agreed-quote)(\/|$)/);
    }
  });
});

describe("robots.ts and Preview noindex protection", () => {
  it("allows indexing on production and disallows private routes", () => {
    expect(isProductionIndexable({ VERCEL_ENV: "production" })).toBe(true);
    expect(getRobotsMetadata({ VERCEL_ENV: "production" })).toEqual({ index: true, follow: true });

    const prodRobots = buildRobotsRules({ VERCEL_ENV: "production" });
    expect(prodRobots.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
    const rules = Array.isArray(prodRobots.rules) ? prodRobots.rules[0] : prodRobots.rules;
    expect(rules.allow).toBe("/");
    expect(rules.disallow).toContain("/admin");
    expect(rules.disallow).toContain("/api/");
    expect(rules.disallow).toContain("/booking/");
    expect(rules.disallow).toContain("/my/");
  });

  it("blocks indexing on Vercel Preview deployments", () => {
    expect(isProductionIndexable({ VERCEL_ENV: "preview" })).toBe(false);
    expect(getRobotsMetadata({ VERCEL_ENV: "preview" })).toEqual({ index: false, follow: false });

    const previewRobots = buildRobotsRules({ VERCEL_ENV: "preview" });
    const rules = Array.isArray(previewRobots.rules) ? previewRobots.rules[0] : previewRobots.rules;
    expect(rules.disallow).toBe("/");
    expect(previewRobots.sitemap).toBeUndefined();
  });
});

describe("structured-data.ts", () => {
  it("emits one canonical Service-Area LocalBusiness entity with no fake streetAddress", () => {
    const homepage = buildHomepageJsonLd();
    const hub = buildLocationsHubJsonLd();
    const lewisville = getPublishedLocationBySlug("lewisville")!;
    const cityGraph = buildLocationPageJsonLd(lewisville);

    for (const payload of [homepage, hub, cityGraph]) {
      const serialized = JSON.stringify(payload);
      expect(serialized).not.toContain("streetAddress");
      const business = payload["@graph"].find(
        (node: Record<string, unknown>) => node["@type"] === "LocalBusiness"
      ) as Record<string, unknown>;
      expect(business["@id"]).toBe(BUSINESS_ENTITY_ID);
    }

    const service = cityGraph["@graph"].find(
      (node: Record<string, unknown>) => node["@type"] === "Service"
    ) as Record<string, unknown>;
    expect(service.provider).toEqual({ "@id": BUSINESS_ENTITY_ID });

    const faqNode = cityGraph["@graph"].find(
      (node: Record<string, unknown>) => node["@type"] === "FAQPage"
    ) as { mainEntity: unknown[] };
    expect(faqNode.mainEntity).toHaveLength(lewisville.faqs.length);
  });
});
