import type { Metadata } from "next";
import { connection } from "next/server";
import SiteNav from "@/components/nav/SiteNav";
import OfferPopup from "@/components/offers/OfferPopup";
import StickyMobileCTA from "@/components/StickyMobileCTA";
import { SelectionProvider } from "@/components/SelectionProvider";
import Hero from "@/components/hero/Hero";
import FirstCleaningOfferBadge from "@/components/hero/FirstCleaningOfferBadge";
import HomeServices from "@/components/sections/HomeServices";
import RealResultsSection from "@/components/sections/RealResultsSection";
import GoogleReviewsSection from "@/components/sections/GoogleReviewsSection";
import HomeHowItWorks from "@/components/sections/HomeHowItWorks";
import HomeFaq from "@/components/sections/HomeFaq";
import HomeFinalCta from "@/components/sections/HomeFinalCta";
import CleaningServiceSelector from "@/components/sections/CleaningServiceSelector";
import ServicesGrid from "@/components/sections/ServicesGrid";
import ServiceComparison from "@/components/sections/ServiceComparison";
import StartingPrices from "@/components/sections/StartingPrices";
import PropertySpecializations from "@/components/sections/PropertySpecializations";
import ServiceArea from "@/components/sections/ServiceArea";
import HomeMoreDetails from "@/components/sections/HomeMoreDetails";
import QuoteSection from "@/components/sections/QuoteSection";
import SiteFooter from "@/components/footer/SiteFooter";
import { getActiveFirstCleaningOffer } from "@/lib/offers/first-cleaning-offer";
import { canonicalUrl } from "@/lib/seo/site-url";
import { buildHomepageJsonLd } from "@/lib/seo/structured-data";

export const metadata: Metadata = {
  title: "Professional Cleaning Services in DFW, TX | CleanPerfecto",
  description:
    "CleanPerfecto provides professional house, deep, move-out, and commercial cleaning across the Dallas–Fort Worth (DFW) area. Get your personalized cleaning quote.",
  alternates: {
    canonical: canonicalUrl("/"),
  },
  openGraph: {
    title: "Professional Cleaning Services in DFW, TX | CleanPerfecto",
    description:
      "CleanPerfecto provides professional house, deep, move-out, and commercial cleaning across the Dallas–Fort Worth (DFW) area. Get your personalized cleaning quote.",
    url: canonicalUrl("/"),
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

export default async function Home() {
  await connection();
  const nowIso = new Date().toISOString();
  const hasActiveOffer = Boolean(getActiveFirstCleaningOffer(new Date()));
  const jsonLd = buildHomepageJsonLd();

  return (
    <SelectionProvider>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SiteNav showOfferAnnouncement={hasActiveOffer} showDesktopPhone />
      <main
        className={`flex-1 pb-20 md:pb-0 ${
          hasActiveOffer ? "pt-[104px] sm:pt-[116px]" : "pt-[72px] sm:pt-[84px]"
        }`}
      >
        <Hero />

        {/* Reference-matched main flow */}
        <RealResultsSection variant="reference" />
        <div id="reviews" className="scroll-mt-28">
          <GoogleReviewsSection variant="reference" />
        </div>
        <HomeServices />
        <HomeHowItWorks />
        <HomeFaq />
        <HomeFinalCta />

        {/* Existing extra content, kept accessible in a tidy expandable area after the main flow */}
        <section
          id="more-details"
          aria-labelledby="more-details-heading"
          className="scroll-mt-28 bg-background px-4 pb-12 sm:px-6 lg:px-8"
        >
          <div className="mx-auto max-w-[1190px]">
            <HomeMoreDetails>
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 sm:px-7 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0">
                  <span
                    id="more-details-heading"
                    className="block text-base font-semibold text-foreground sm:text-lg"
                  >
                    More about our services, pricing and offers
                  </span>
                  <span className="mt-0.5 block text-sm text-[#506077]">
                    Service details, starting prices, add-ons, specializations, first-cleaning offer and referrals.
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-white text-xl leading-none text-[#17696b]"
                >
                  <span className="group-open:hidden">+</span>
                  <span className="hidden group-open:inline">&minus;</span>
                </span>
              </summary>
              <div className="border-t border-border bg-background">
                <div className="flex justify-center px-4 pt-8">
                  <FirstCleaningOfferBadge nowIso={nowIso} variant="homepage" />
                </div>
                <CleaningServiceSelector />
                <ServicesGrid />
                <ServiceComparison />
                <StartingPrices />
                <PropertySpecializations />
                <ServiceArea />
                <QuoteSection />
              </div>
            </HomeMoreDetails>
          </div>
        </section>
      </main>
      <SiteFooter />
      <StickyMobileCTA showCallButton />
      <OfferPopup />
    </SelectionProvider>
  );
}
