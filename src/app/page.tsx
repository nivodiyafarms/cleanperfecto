import SiteNav from "@/components/nav/SiteNav";
import StickyMobileCTA from "@/components/StickyMobileCTA";
import { SelectionProvider } from "@/components/SelectionProvider";
import Hero from "@/components/hero/Hero";
import RealResultsSection from "@/components/sections/RealResultsSection";
import GoogleReviewsSection from "@/components/sections/GoogleReviewsSection";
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

// Offer copy and the seasonal holiday hero touch are request-time via Hero's
// connection() + server nowIso. No long ISR window around Dec 1 / Jan 1 / Jan 8
// midnights. Residual lag: only the brief client sync after hydration if the
// visitor's clock differs from the server by a second or two.

export default function Home() {
  return (
    <SelectionProvider>
      <SiteNav />
      <main className="flex-1 pb-20 md:pb-0">
        <Hero />
        <RealResultsSection />
        <GoogleReviewsSection />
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
