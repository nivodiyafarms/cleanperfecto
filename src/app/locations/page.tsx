import type { Metadata } from "next";
import Link from "next/link";
import SiteNav from "@/components/nav/SiteNav";
import OfferPopup from "@/components/offers/OfferPopup";
import SiteFooter from "@/components/footer/SiteFooter";
import StickyMobileCTA from "@/components/StickyMobileCTA";
import LocationsDirectory from "@/components/locations/LocationsDirectory";
import { getAllLocations } from "@/lib/locations/locations";
import { canonicalUrl, getRobotsMetadata } from "@/lib/seo/site-url";
import { buildLocationsHubJsonLd } from "@/lib/seo/structured-data";

export const metadata: Metadata = {
  title: "DFW Cleaning Service Locations | CleanPerfecto",
  description:
    "Explore all 52 Dallas–Fort Worth (DFW) cities served by CleanPerfecto. Book house, deep, move-out, and commercial cleaning with upfront quotes and supplies included.",
  robots: getRobotsMetadata(),
  alternates: {
    canonical: canonicalUrl("/locations"),
  },
  openGraph: {
    title: "DFW Cleaning Service Locations | CleanPerfecto",
    description:
      "Explore all 52 Dallas–Fort Worth (DFW) cities served by CleanPerfecto. Request a personalized cleaning quote in under a minute.",
    url: canonicalUrl("/locations"),
    type: "website",
    siteName: "CleanPerfecto",
    locale: "en_US",
    images: [
      {
        url: "/images/cleanperfecto-hero-poster.webp",
        width: 1200,
        height: 630,
        alt: "CleanPerfecto professional home cleaning across Dallas–Fort Worth",
      },
    ],
  },
};

export default function LocationsPage() {
  const locations = getAllLocations();
  const jsonLd = buildLocationsHubJsonLd();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SiteNav />
      <main className="flex-1 bg-background pt-20 pb-12 sm:pt-24 sm:pb-16">
        <section className="px-4 pt-2 pb-4 sm:px-6 sm:pt-4 sm:pb-6 lg:px-8">
          <div className="mx-auto max-w-6xl">
            <nav aria-label="Breadcrumb" className="text-xs text-muted sm:text-sm">
              <ol className="flex flex-wrap items-center gap-1.5">
                <li>
                  <Link href="/" className="inline-flex min-h-11 items-center underline-offset-4 hover:text-foreground hover:underline">
                    Home
                  </Link>
                </li>
                <li aria-hidden="true">/</li>
                <li aria-current="page" className="font-medium text-foreground">
                  Locations
                </li>
              </ol>
            </nav>

            <div className="mt-1 rounded-2xl border border-border bg-background-alt p-5 sm:rounded-3xl sm:p-8 lg:p-10">
              <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-5xl">
                DFW Cities We Clean
              </h1>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
                Professional house, deep, move-out, and commercial cleaning across 52 Dallas–Fort Worth communities—with supplies included and clear upfront pricing.
              </p>
            </div>
          </div>
        </section>

        <section className="px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div className="mx-auto max-w-6xl">
            <LocationsDirectory locations={locations} />
          </div>
        </section>
      </main>
      <SiteFooter />
      <StickyMobileCTA href="/quote" label="Get My Cleaning Quote" showCallButton />
      <OfferPopup />
    </>
  );
}
