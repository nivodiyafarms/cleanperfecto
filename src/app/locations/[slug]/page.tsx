import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import SiteNav from "@/components/nav/SiteNav";
import OfferPopup from "@/components/offers/OfferPopup";
import SiteFooter from "@/components/footer/SiteFooter";
import StickyMobileCTA from "@/components/StickyMobileCTA";
import RealResultsSection from "@/components/sections/RealResultsSection";
import GoogleReviewsSection from "@/components/sections/GoogleReviewsSection";
import LocationFaqAccordion from "@/components/locations/LocationFaqAccordion";
import {
  buildCityQuoteHref,
  getNearbyLocations,
  getPublishedLocationBySlug,
  getPublishedLocations,
} from "@/lib/locations/locations";
import { getActiveFirstCleaningOffer } from "@/lib/offers/first-cleaning-offer";
import { canonicalUrl, getRobotsMetadata } from "@/lib/seo/site-url";
import { buildLocationPageJsonLd } from "@/lib/seo/structured-data";
import { SITE_CONTACT } from "@/lib/site-contact";

export const dynamicParams = false;
export const revalidate = 3600;

export function generateStaticParams() {
  return getPublishedLocations().map((location) => ({
    slug: location.slug,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const location = getPublishedLocationBySlug(slug);
  if (!location) {
    return {};
  }

  const url = canonicalUrl(`/locations/${location.slug}`);
  return {
    title: location.metaTitle,
    description: location.metaDescription,
    robots: getRobotsMetadata(),
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: location.metaTitle,
      description: location.metaDescription,
      url,
      type: "website",
      images: [
        {
          url: "/images/cleanperfecto-hero-poster.webp",
          width: 1200,
          height: 630,
          alt: `CleanPerfecto house cleaning in ${location.name}, TX`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: location.metaTitle,
      description: location.metaDescription,
      images: ["/images/cleanperfecto-hero-poster.webp"],
    },
  };
}

function CheckCircleIcon() {
  return (
    <span
      aria-hidden="true"
      className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-background-alt text-[#17696b]"
    >
      <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
        <path
          d="m5.5 10.25 2.75 2.75 6.25-6.25"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

const TRUST_PILLARS = [
  {
    title: "24-hour Make-It-Right Promise",
    detail: "For missed areas in agreed scope",
  },
  {
    title: "Clear pricing",
    detail: "Final rate confirmed in advance",
  },
  {
    title: "Flexible service",
    detail: "One-time or recurring visits",
  },
] as const;

const HOW_IT_WORKS_STEPS = [
  {
    step: "1",
    title: "Request your quote",
    detail: "Enter your ZIP, home size, and cleaning type to see your upfront estimate range in under a minute.",
  },
  {
    step: "2",
    title: "Confirm scope and schedule",
    detail: "We confirm your final rate, cleaning checklist, and appointment window before arrival.",
  },
  {
    step: "3",
    title: "Walk into a spotless home",
    detail: "Our team brings supplies and handles the detailed work—backed by our 24-Hour Promise.",
  },
] as const;

export default async function CityLocationPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const location = getPublishedLocationBySlug(slug);
  if (!location) {
    notFound();
  }

  const quoteHref = buildCityQuoteHref(location.name);
  const nearbyLocations = getNearbyLocations(location);
  const publishedNearby = nearbyLocations.filter((loc) => loc.published);
  const otherNearby = nearbyLocations.filter((loc) => !loc.published);
  const jsonLd = buildLocationPageJsonLd(location);
  const hasActiveOffer = Boolean(getActiveFirstCleaningOffer(new Date()));

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SiteNav
        showOfferAnnouncement={hasActiveOffer}
        quoteHref={quoteHref}
        showDesktopPhone
      />

      <main
        className={`flex-1 bg-background ${
          hasActiveOffer ? "pt-[104px] sm:pt-[116px]" : "pt-[72px] sm:pt-[84px]"
        }`}
      >
        {/* 1. REFERENCE-MATCHED BRIGHT LIGHT-WASH HERO */}
        <section className="px-4 pt-3 pb-4 sm:px-6 sm:pt-5 lg:px-8">
          <div className="mx-auto max-w-[1190px]">
            <nav aria-label="Breadcrumb" className="text-[13px] text-muted">
              <ol className="flex flex-wrap items-center gap-1.5">
                <li>
                  <Link
                    href="/locations"
                    className="inline-flex min-h-9 items-center underline underline-offset-4 transition-colors hover:text-foreground"
                  >
                    Locations
                  </Link>
                </li>
                <li aria-hidden="true">/</li>
                <li aria-current="page" className="font-medium text-foreground">
                  {location.name}, {location.state}
                </li>
              </ol>
            </nav>

            <div className="relative mt-2 overflow-hidden rounded-[18px] bg-background-alt">
              {/* Mobile hero photo — vivid clean living room fading smoothly into light-wash card */}
              <div className="relative h-44 w-full overflow-hidden md:hidden">
                <Image
                  src="/images/cleanperfecto-hero-poster.webp"
                  alt={`Clean living room cleaned by CleanPerfecto in ${location.name}, TX`}
                  fill
                  priority
                  sizes="100vw"
                  className="object-cover object-[center_58%]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-background-alt via-background-alt/65 to-transparent"
                />
              </div>

              {/* Desktop hero photo — starts around 36% width, fades in quickly, vivid across right half */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 hidden w-[66%] md:block"
              >
                <Image
                  src="/images/cleanperfecto-hero-poster.webp"
                  alt=""
                  fill
                  priority
                  sizes="(min-width: 768px) 66vw, 100vw"
                  className="object-cover object-[60%_65%]"
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      "linear-gradient(90deg, var(--background-alt) 0%, var(--background-alt) 8%, rgba(241, 250, 251, 0.88) 17%, rgba(241, 250, 251, 0.35) 28%, rgba(241, 250, 251, 0) 40%)",
                  }}
                />
              </div>

              {/* Hero copy */}
              <div className="relative z-10 px-5 pt-2 pb-6 sm:px-8 sm:pt-4 sm:pb-8 md:min-h-[470px] md:flex md:flex-col md:justify-center md:px-10 md:py-14 lg:min-h-[500px] lg:px-12 lg:py-16">
                <div className="max-w-[540px]">
                  <h1 className="break-words text-[2.15rem] leading-[1.04] font-bold tracking-[-0.03em] text-foreground sm:text-[3rem] lg:text-[4.15rem]">
                    House cleaning
                    <br />
                    in {location.name}, {location.state}
                  </h1>

                  <p className="mt-4 max-w-[390px] text-[15px] leading-[1.55] text-[#506077] sm:mt-5 sm:text-[17px]">
                    Get your weekends back with professional cleaning for busy {location.name} households.
                  </p>

                  <div className="mt-5 flex flex-col gap-2.5 sm:mt-6 sm:flex-row sm:items-center sm:gap-3">
                    <Link
                      href={quoteHref}
                      className="inline-flex h-[52px] w-full items-center justify-center rounded-[8px] bg-primary px-6 text-[15px] font-semibold text-foreground transition-colors hover:bg-[#17696b] hover:text-white sm:w-auto sm:px-7"
                    >
                      Get my cleaning quote
                    </Link>
                    <a
                      href={SITE_CONTACT.phoneHref}
                      className="inline-flex h-[52px] w-full items-center justify-center rounded-[8px] border border-border bg-white px-6 text-[15px] font-semibold text-foreground transition-colors hover:border-[#17696b] sm:w-auto sm:px-7"
                    >
                      Call or text us
                    </a>
                  </div>

                  <p className="mt-3.5 text-[13px] text-[#506077]">
                    Personalized pricing. Scope confirmed before service.
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px]">
                    <span aria-label="5 out of 5 stars" className="tracking-tight text-[#d4af37]">
                      ★★★★★
                    </span>
                    <a
                      href="#reviews"
                      className="inline-flex min-h-10 items-center font-semibold text-foreground underline underline-offset-4 transition-colors hover:text-[#17696b]"
                    >
                      5.0 on Google
                    </a>
                    <span className="font-semibold text-foreground">Reviews across DFW</span>
                  </div>
                </div>
              </div>
            </div>

            {/* 2. CRISP 3-ITEM CHECKMARK TRUST STRIP */}
            <div
              aria-label="Service guarantees"
              className="mt-5 grid grid-cols-1 divide-y divide-border border-b border-border pb-5 md:mt-6 md:grid-cols-3 md:divide-x md:divide-y-0 md:pb-6"
            >
              {TRUST_PILLARS.map((pillar, index) => (
                <div
                  key={pillar.title}
                  className={`flex items-start gap-3 py-3 md:py-1 ${
                    index === 0 ? "md:pr-6" : index === 1 ? "md:px-6" : "md:pl-6"
                  }`}
                >
                  <CheckCircleIcon />
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-foreground">{pillar.title}</p>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-[#506077]">
                      {pillar.detail}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 3. PAIN POINTS & TAILORED SERVICES */}
        <section
          id="services"
          aria-labelledby="city-services-heading"
          className="px-4 py-8 sm:px-6 sm:py-12 lg:px-8 lg:py-16"
        >
          <div className="mx-auto max-w-[1190px]">
            <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-12">
              <div className="min-w-0 space-y-5">
                <h2
                  id="city-services-heading"
                  className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
                >
                  {location.servicesHeading}
                </h2>
                <p className="text-base leading-relaxed text-[#506077]">
                  {location.servicesIntro}
                </p>
                <div className="overflow-hidden rounded-[18px] border border-border bg-background-alt">
                  <Image
                    src="/images/home-cleaning.webp"
                    alt={`Professional residential cleaning in ${location.name}, TX`}
                    width={960}
                    height={640}
                    className="h-52 w-full object-cover sm:h-64"
                  />
                  <div className="p-4 sm:p-5">
                    <p className="text-base font-semibold text-foreground">
                      {location.localContextHeading}
                    </p>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#506077]">
                      {location.localContextBody}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {location.serviceCards.map((service) => (
                  <article
                    key={service.id}
                    className="flex min-w-0 flex-col justify-between rounded-[18px] border border-border bg-background p-5 transition-colors hover:border-primary"
                  >
                    <div>
                      <p className="text-xs font-medium text-[#506077]">{service.prompt}</p>
                      <h3 className="mt-1 text-lg font-semibold text-foreground">
                        {service.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-[#506077]">
                        {service.summary}
                      </p>
                    </div>
                    <div className="mt-4 pt-2">
                      <Link
                        href={quoteHref}
                        className="inline-flex min-h-11 items-center text-sm font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 transition-colors hover:text-[#17696b]"
                      >
                        Get a {location.name} quote
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            </div>

            {/* 4. RECURRING 10% SAVINGS CALLOUT */}
            <div className="mt-8 rounded-[18px] bg-[#133c40] px-5 py-6 text-white sm:mt-10 sm:px-8 sm:py-8">
              <div className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-center">
                <div className="max-w-2xl min-w-0">
                  <h3 className="text-xl font-semibold tracking-tight sm:text-2xl">
                    {location.recurringHeading}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/80 sm:text-base">
                    {location.recurringBody}
                  </p>
                </div>
                <Link
                  href={quoteHref}
                  className="inline-flex h-[52px] w-full shrink-0 items-center justify-center rounded-[8px] bg-primary px-6 text-[15px] font-semibold text-foreground transition-colors hover:bg-secondary md:w-auto"
                >
                  Get a recurring quote
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* 5. REAL BEFORE & AFTER VIDEOS */}
        <RealResultsSection />

        {/* 6. LIVE SYNCED GOOGLE REVIEWS */}
        <div id="reviews" className="scroll-mt-28">
          <GoogleReviewsSection />
        </div>

        {/* 7. HOW IT WORKS + TRANSPARENT PRICING */}
        <section
          id="how-it-works"
          aria-labelledby="city-how-it-works-heading"
          className="border-y border-border bg-background-alt px-4 py-10 sm:px-6 sm:py-14 lg:px-8"
        >
          <div className="mx-auto max-w-[1190px]">
            <div className="max-w-2xl">
              <h2
                id="city-how-it-works-heading"
                className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl"
              >
                Your next {location.name} clean, made simple
              </h2>
              <p className="mt-2 text-base text-[#506077]">
                Every online quote shows your full estimate range with supplies included—never separate supply charges or surprise fees.
              </p>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-6">
              {HOW_IT_WORKS_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-[18px] border border-border border-t-4 border-t-primary bg-background p-5"
                >
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-background-alt text-sm font-semibold text-foreground">
                    {item.step}
                  </span>
                  <h3 className="mt-3 text-lg font-semibold text-foreground">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#506077]">{item.detail}</p>
                </div>
              ))}
            </div>

            <div className="mt-6">
              <Link
                href={quoteHref}
                className="inline-flex h-[52px] w-full items-center justify-center rounded-[8px] bg-primary px-7 text-[15px] font-semibold text-foreground transition-colors hover:bg-[#17696b] hover:text-white sm:w-auto"
              >
                Get my cleaning quote
              </Link>
            </div>
          </div>
        </section>

        {/* 8. LOCAL NEIGHBORHOODS & VERIFIED ZIP COVERAGE */}
        <section
          aria-labelledby="city-coverage-heading"
          className="px-4 py-10 sm:px-6 sm:py-14 lg:px-8"
        >
          <div className="mx-auto grid max-w-[1190px] grid-cols-1 gap-8 md:grid-cols-2 md:gap-10">
            <div className="min-w-0">
              <h2
                id="city-coverage-heading"
                className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl"
              >
                Areas we clean in {location.name}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#506077] sm:text-base">
                CleanPerfecto serves {location.county} homes, townhomes, apartments, and commercial spaces across {location.name}.
              </p>
              <ul className="mt-4 flex flex-wrap gap-2">
                {location.neighborhoods.map((neighborhood) => (
                  <li
                    key={neighborhood}
                    className="rounded-full border border-border bg-background-alt px-3.5 py-1.5 text-sm text-foreground"
                  >
                    {neighborhood}
                  </li>
                ))}
              </ul>
            </div>

            <div className="min-w-0 rounded-[18px] border border-border bg-background-alt/60 p-5 sm:p-6">
              <h3 className="text-lg font-semibold text-foreground">
                Verified {location.name} ZIP codes
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#506077]">
                Enter your exact ZIP code in Step 1 of our quote form so we calculate accurate availability and pricing for your address.
              </p>
              <ul className="mt-4 flex flex-wrap gap-2">
                {location.zipCodes.map((zip) => (
                  <li
                    key={zip}
                    className="rounded-lg border border-border bg-background px-3 py-1.5 font-mono text-sm font-medium text-foreground"
                  >
                    {zip}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* 9. CITY-SPECIFIC FAQs */}
        <section
          aria-labelledby="city-faq-heading"
          className="border-t border-border bg-background-alt px-4 py-10 sm:px-6 sm:py-14 lg:px-8"
        >
          <div className="mx-auto max-w-4xl">
            <div className="max-w-2xl">
              <h2
                id="city-faq-heading"
                className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl"
              >
                Questions about cleaning in {location.name}?
              </h2>
              <p className="mt-2 text-base text-[#506077]">
                Not sure which service fits your home? Call or text us at{" "}
                <a
                  href={SITE_CONTACT.phoneHref}
                  className="font-medium text-foreground underline underline-offset-4 hover:text-[#17696b]"
                >
                  {SITE_CONTACT.phoneDisplay}
                </a>
                .
              </p>
            </div>

            <div className="mt-6">
              <LocationFaqAccordion faqs={location.faqs} />
            </div>
          </div>
        </section>

        {/* 10. NEARBY DFW LOCATIONS & FINAL CTA */}
        <section id="quote" className="px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
          <div className="mx-auto max-w-[1190px] space-y-8">
            <div className="rounded-[18px] bg-[#133c40] px-5 py-8 text-center text-white sm:px-10 sm:py-12">
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Make a clean {location.name} home your next plan.
              </h2>
              <p className="mx-auto mt-3 max-w-xl text-base text-white/80">
                Request a personalized quote for your {location.name} property today. Supplies included, clear range upfront, and backed by our 24-Hour Make-It-Right Promise.
              </p>
              <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link
                  href={quoteHref}
                  className="inline-flex h-[52px] w-full items-center justify-center rounded-[8px] bg-primary px-8 text-[15px] font-semibold text-foreground transition-colors hover:bg-secondary sm:w-auto"
                >
                  Get my cleaning quote
                </Link>
                <a
                  href={SITE_CONTACT.phoneHref}
                  className="inline-flex h-[52px] w-full items-center justify-center rounded-[8px] border border-white/35 px-7 text-[15px] font-medium text-white transition-colors hover:border-white hover:bg-white/10 sm:w-auto"
                >
                  Call or Text {SITE_CONTACT.phoneDisplay}
                </a>
              </div>
            </div>

            <div className="border-t border-border pt-6">
              <h3 className="text-base font-semibold text-foreground">
                Nearby DFW locations
              </h3>
              <div className="mt-3 flex flex-wrap gap-2">
                {publishedNearby.map((nearby) => (
                  <Link
                    key={nearby.slug}
                    href={`/locations/${nearby.slug}`}
                    className="inline-flex min-h-11 items-center rounded-full border border-border bg-background-alt px-4 py-2 text-sm font-medium text-foreground transition-colors hover:border-primary hover:bg-primary/15"
                  >
                    {nearby.name}, TX
                  </Link>
                ))}
                {otherNearby.map((nearby) => (
                  <Link
                    key={nearby.slug}
                    href={buildCityQuoteHref(nearby.name)}
                    className="inline-flex min-h-11 items-center rounded-full border border-border bg-background px-4 py-2 text-sm text-[#506077] transition-colors hover:border-primary hover:text-foreground"
                  >
                    Quote in {nearby.name}
                  </Link>
                ))}
                <Link
                  href="/locations"
                  className="inline-flex min-h-11 items-center rounded-full border border-foreground/20 px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary"
                >
                  View all 52 DFW locations
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
      <StickyMobileCTA
        href={quoteHref}
        label="Get My Cleaning Quote"
        showCallButton
      />
      <OfferPopup quoteHref={quoteHref} />
    </>
  );
}
