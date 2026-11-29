import SiteNav from "@/components/nav/SiteNav";
import StickyMobileCTA from "@/components/StickyMobileCTA";
import { SelectionProvider } from "@/components/SelectionProvider";
import Hero from "@/components/hero/Hero";
import GoogleReviewsSection from "@/components/sections/GoogleReviewsSection";
import RealResultsSection from "@/components/sections/RealResultsSection";
import CleaningServiceSelector from "@/components/sections/CleaningServiceSelector";
import TrustIndicators from "@/components/sections/TrustIndicators";
import HowItWorks from "@/components/sections/HowItWorks";
import ServicesGrid from "@/components/sections/ServicesGrid";
import ServiceComparison from "@/components/sections/ServiceComparison";
import StartingPrices from "@/components/sections/StartingPrices";
import PropertySpecializations from "@/components/sections/PropertySpecializations";
import ServiceArea from "@/components/sections/ServiceArea";
import QuoteSection from "@/components/sections/QuoteSection";
import SiteFooter from "@/components/footer/SiteFooter";

// The first-cleaning offer badge transitions automatically based on server
// time (src/lib/offers/first-cleaning-offer.ts). JS clients re-evaluate
// every second client-side. Without periodic regeneration a statically
// cached page would keep serving build-time offer copy to non-JS
// clients/crawlers past a deadline for up to this revalidate window.
export const revalidate = 3600;

export default function Home() {
  return (
    <SelectionProvider>
      <SiteNav />
      <main className="flex-1 pb-20 md:pb-0">
        <Hero />
        <GoogleReviewsSection />
        <RealResultsSection />
        <CleaningServiceSelector />
        <TrustIndicators />
        <HowItWorks />
        <ServicesGrid />
        <ServiceComparison />
        <StartingPrices />
        <PropertySpecializations />
        <ServiceArea />
        <QuoteSection />
      </main>
      <SiteFooter />
      <StickyMobileCTA />
    </SelectionProvider>
  );
}
