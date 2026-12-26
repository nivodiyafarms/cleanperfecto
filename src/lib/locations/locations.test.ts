import { describe, expect, it } from "vitest";
import {
  buildCityQuoteHref,
  DFW_LOCATIONS,
  getAllLocations,
  getDirectoryOnlyLocations,
  getLocationBySlug,
  getNearbyLocations,
  getPublishedLocationBySlug,
  getPublishedLocations,
} from "@/lib/locations/locations";
import { ZIP_TRAVEL_CONFIG } from "@/lib/pricing/zip-travel";

const EXPECTED_WAVE_1_SLUGS = [
  "frisco",
  "lewisville",
  "celina",
  "prosper",
  "aubrey",
  "little-elm",
  "plano",
  "fort-worth",
  "the-colony",
  "irving",
  "coppell",
  "denton",
];

describe("DFW_LOCATIONS configuration", () => {
  it("contains exactly 52 approved DFW cities and excludes Mansfield and Crowley", () => {
    const all = getAllLocations();
    expect(all).toHaveLength(52);
    const names = all.map((c) => c.name.toLowerCase());
    expect(names).not.toContain("mansfield");
    expect(names).not.toContain("crowley");
  });

  it("has no duplicate slugs or city names", () => {
    const slugs = DFW_LOCATIONS.map((c) => c.slug);
    const names = DFW_LOCATIONS.map((c) => c.name);
    expect(new Set(slugs).size).toBe(52);
    expect(new Set(names).size).toBe(52);
  });

  it("publishes exactly the 12 approved Wave 1 cities and keeps 40 directory-only", () => {
    const published = getPublishedLocations();
    const directoryOnly = getDirectoryOnlyLocations();

    expect(published).toHaveLength(12);
    expect(directoryOnly).toHaveLength(40);
    expect(published.map((c) => c.slug)).toEqual(EXPECTED_WAVE_1_SLUGS);
  });

  it("returns undefined from getPublishedLocationBySlug for unpublished or unknown cities", () => {
    expect(getPublishedLocationBySlug("lewisville")?.name).toBe("Lewisville");
    expect(getPublishedLocationBySlug("mckinney")).toBeUndefined();
    expect(getPublishedLocationBySlug("mansfield")).toBeUndefined();
    expect(getLocationBySlug("mckinney")?.name).toBe("McKinney");
  });

  it("only references valid slugs in nearbySlugs", () => {
    const validSlugs = new Set(DFW_LOCATIONS.map((c) => c.slug));
    for (const loc of DFW_LOCATIONS) {
      expect(loc.nearbySlugs.length).toBeGreaterThan(0);
      for (const nearbySlug of loc.nearbySlugs) {
        expect(validSlugs.has(nearbySlug)).toBe(true);
        expect(nearbySlug).not.toBe(loc.slug);
      }
      expect(getNearbyLocations(loc)).toHaveLength(loc.nearbySlugs.length);
    }
  });

  it("only lists ZIP codes that exist in ZIP_TRAVEL_CONFIG", () => {
    const configuredZips = new Set(ZIP_TRAVEL_CONFIG.map((entry) => entry.zip));
    for (const loc of DFW_LOCATIONS) {
      expect(loc.zipCodes.length).toBeGreaterThan(0);
      for (const zip of loc.zipCodes) {
        expect(configuredZips.has(zip)).toBe(true);
      }
    }
  });

  it("gives every published Wave 1 city unique metadata, H1, and local FAQs", () => {
    const published = getPublishedLocations();
    const titles = new Set(published.map((c) => c.metaTitle));
    const descriptions = new Set(published.map((c) => c.metaDescription));
    const headlines = new Set(published.map((c) => c.heroHeadline));
    const contextBodies = new Set(published.map((c) => c.localContextBody));

    expect(titles.size).toBe(12);
    expect(descriptions.size).toBe(12);
    expect(headlines.size).toBe(12);
    expect(contextBodies.size).toBe(12);

    for (const city of published) {
      expect(city.serviceCards).toHaveLength(4);
      expect(city.faqs.length).toBeGreaterThanOrEqual(4);
      expect(city.neighborhoods.length).toBeGreaterThanOrEqual(4);
    }
  });

  it("builds city-only /quote?city= links without pre-filling ZIP", () => {
    expect(buildCityQuoteHref("Lewisville")).toBe("/quote?city=Lewisville");
    expect(buildCityQuoteHref("The Colony")).toBe("/quote?city=The+Colony");
    expect(buildCityQuoteHref("Fort Worth")).not.toContain("zip=");
  });
});
