"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  buildCityQuoteHref,
  LOCATION_REGIONS,
  type DfwLocation,
  type LocationRegion,
} from "@/lib/locations/locations";

interface LocationsDirectoryProps {
  locations: readonly DfwLocation[];
}

export default function LocationsDirectory({ locations }: LocationsDirectoryProps) {
  const [query, setQuery] = useState("");
  const [selectedRegion, setSelectedRegion] = useState<LocationRegion | "All">("All");

  const normalizedQuery = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    return locations.filter((loc) => {
      if (selectedRegion !== "All" && loc.region !== selectedRegion) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        loc.name.toLowerCase().includes(normalizedQuery) ||
        loc.county.toLowerCase().includes(normalizedQuery) ||
        loc.region.toLowerCase().includes(normalizedQuery) ||
        loc.zipCodes.some((zip) => zip.includes(normalizedQuery))
      );
    });
  }, [locations, normalizedQuery, selectedRegion]);

  const featured = useMemo(() => filtered.filter((loc) => loc.published), [filtered]);
  const directoryOnly = useMemo(() => filtered.filter((loc) => !loc.published), [filtered]);

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Search + region filter bar */}
      <div className="space-y-3">
        <div className="relative">
          <label htmlFor="dfw-location-search" className="sr-only">
            Search DFW city or ZIP code
          </label>
          <input
            id="dfw-location-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by city, county, or ZIP (e.g. Frisco, 75067)..."
            className="min-h-12 w-full rounded-2xl border border-border bg-background px-4 py-3 text-base text-foreground placeholder:text-muted transition-colors focus:border-primary"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-2 inline-flex min-h-11 -translate-y-1/2 items-center px-3 text-sm font-medium text-muted hover:text-foreground"
            >
              Clear
            </button>
          )}
        </div>

        {/* Region filter pills — horizontal scroll on narrow screens, clean wrap on larger */}
        <div
          role="group"
          aria-label="Filter cities by DFW region"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
        >
          <button
            type="button"
            onClick={() => setSelectedRegion("All")}
            aria-pressed={selectedRegion === "All"}
            className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
              selectedRegion === "All"
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-background text-foreground hover:border-primary"
            }`}
          >
            All ({locations.length})
          </button>
          {LOCATION_REGIONS.map((region) => {
            const active = selectedRegion === region;
            return (
              <button
                key={region}
                type="button"
                onClick={() => setSelectedRegion(region)}
                aria-pressed={active}
                className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-background text-foreground hover:border-primary"
                }`}
              >
                {region}
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-border bg-background-alt p-6 text-center sm:p-8">
          <p className="text-base font-medium text-foreground">
            No matching city found for &ldquo;{query}&rdquo;.
          </p>
          <p className="mt-2 text-sm text-muted">
            Enter your exact ZIP code in our quote form to check availability for your address.
          </p>
          <div className="mt-5 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href="/quote"
              className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-secondary sm:w-auto"
            >
              Check my ZIP &amp; get a quote
            </Link>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSelectedRegion("All");
              }}
              className="inline-flex min-h-11 items-center justify-center px-4 text-sm font-medium text-muted underline underline-offset-4 hover:text-foreground"
            >
              Reset filters
            </button>
          </div>
        </div>
      ) : (
        <>
          {featured.length > 0 && (
            <section aria-labelledby="featured-cities-heading" className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2
                  id="featured-cities-heading"
                  className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                  Featured DFW service pages
                </h2>
                <p className="text-sm text-muted">
                  {featured.length} {featured.length === 1 ? "city" : "cities"} with local guides
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {featured.map((city) => (
                  <article
                    key={city.slug}
                    className="flex min-w-0 flex-col justify-between rounded-2xl border border-border bg-background p-5 transition-colors hover:border-primary"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-lg font-semibold text-foreground">
                          {city.name}, {city.state}
                        </h3>
                        <span className="shrink-0 rounded-full bg-background-alt px-2.5 py-1 text-xs font-medium text-muted">
                          {city.county}
                        </span>
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-muted">
                        {city.published ? city.heroSubheadline : ""}
                      </p>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-border pt-4">
                      <Link
                        href={`/locations/${city.slug}`}
                        className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full bg-foreground px-4 py-2 text-sm font-medium text-background transition-colors hover:bg-foreground/90"
                      >
                        Explore {city.name}
                      </Link>
                      <Link
                        href={buildCityQuoteHref(city.name)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full bg-primary px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-secondary"
                      >
                        Get a quote
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {directoryOnly.length > 0 && (
            <section aria-labelledby="more-dfw-cities-heading" className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2
                  id="more-dfw-cities-heading"
                  className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                  More DFW cities we serve
                </h2>
                <p className="text-sm text-muted">
                  Direct quote available in {directoryOnly.length}{" "}
                  {directoryOnly.length === 1 ? "community" : "communities"}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {directoryOnly.map((city) => (
                  <div
                    key={city.slug}
                    className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-border bg-background-alt/60 px-4 py-3.5 transition-colors hover:border-primary"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-base font-semibold text-foreground">
                        {city.name}, {city.state}
                      </p>
                      <p className="truncate text-xs text-muted">{city.county}</p>
                    </div>
                    <Link
                      href={buildCityQuoteHref(city.name)}
                      className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary hover:bg-primary/15"
                    >
                      Get a quote
                    </Link>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
