import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import SiteNav from "@/components/nav/SiteNav";
import SiteFooter from "@/components/footer/SiteFooter";
import StickyMobileCTA from "@/components/StickyMobileCTA";
import FirstCleaningOfferBadge from "@/components/hero/FirstCleaningOfferBadge";
import RealResultsSection from "@/components/sections/RealResultsSection";
import GoogleReviewsSection from "@/components/sections/GoogleReviewsSection";
import LocationFaqAccordion from "@/components/locations/LocationFaqAccordion";
import {
  buildCityQuoteHref,
  getNearbyLocations,
  getPublishedLocationBySlug,
  getPublishedLocations,
} from "@/lib/locations/locations";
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
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="h-5 w-5 shrink-0 text-primary">
      <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="m6.75 10.25 2.15 2.15 4.35-4.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const TRUST_PILLARS = [
  {
    title: "24-Hour Make-It-Right Promise",
    detail: "If anything in your agreed scope is missed, tell us within 24 hours and we return to fix it.",
  },
  {
    title: "Supplies Always Included",
    detail: "Standard cleaning supplies and equipment are built into the quote range you see.",
  },
  {
    title: "Clear Upfront Quote Range",
    detail: "Honest pricing tailored to your home, with your final rate confirmed before service.",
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
  const nowIso = new Date().toISOString();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SiteNav />

      <main className="flex-1 bg-background pt-18 sm:pt-20">
        {/* 1. MOBILE-FIRST HERO — compact above-the-fold at 375x667 & 390x844 */}
        <section className="relative overflow-hidden bg-foreground px-4 pt-6 pb-8 text-white sm:px-6 sm:pt-10 sm:pb-12 lg:px-8 lg:pt-14 lg:pb-16">
          <div className="mx-auto grid max-w-6xl items-center gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-12">
            <div className="min-w-0">
              <nav aria-label="Breadcrumb" className="text-xs text-white/75 sm:text-sm">
                <ol className="flex flex-wrap items-center gap-1.5">
                  <li>
                    <Link href="/" className="inline-flex min-h-11 items-center hover:text-white">
                      Home
                    </Link>
                  </li>
                  <li aria-hidden="true">/</li>
                  <li>
                    <Link href="/locations" className="inline-flex min-h-11 items-center hover:text-white">
                      Locations
                    </Link>
                  </li>
                  <li aria-hidden="true">/</li>
                  <li aria-current="page" className="font-medium text-white">
                    {location.name}, {location.state}
                  </li>
                </ol>
              </nav>

              <h1 className="mt-1 break-words text-3xl font-semibold tracking-tight text-balance text-white sm:text-4xl lg:text-5xl">
                {location.heroHeadline}
              </h1>

              <p className="mt-3 max-w-xl text-base leading-relaxed text-white/85 sm:mt-4 sm:text-lg">
                {location.heroSubheadline}
              </p>

              <div className="mt-4">
                <FirstCleaningOfferBadge nowIso={nowIso} variant="homepage" />
              </div>

              <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link
                  href={quoteHref}
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-7 py-3 text-base font-semibold text-foreground transition-colors hover:bg-secondary sm:w-auto"
                >
                  Get My Cleaning Quote
                </Link>
                <a
                  href={SITE_CONTACT.phoneHref}
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-full border border-white/35 px-6 py-3 text-base font-medium text-white transition-colors hover:border-white hover:bg-white/10 sm:w-auto"
                >
                  Call or Text Us
                </a>
              </div>

              <p className="mt-3 text-xs text-white/75 sm:text-sm">
                Enter your {location.name} ZIP in Step 1 for an exact estimate range. Supplies always included.
              </p>
            </div>

            <div className="relative hidden overflow-hidden rounded-2xl border border-white/15 lg:block">
              <Image
                src="/images/cleanperfecto-hero-poster.webp"
                alt={`Clean living space cleaned by CleanPerfecto in ${location.name}, TX`}
                width={1200}
                height={900}
                priority
                className="h-auto w-full object-cover"
              />
            </div>
          </div>
        </section>

        {/* 2. TRUST BAR */}
        <section aria-label="Service guarantees" className="border-b border-border bg-background-alt px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-3 md:gap-6">
            {TRUST_PILLARS.map((pillar) => (
              <div key={pillar.title} className="flex items-start gap-3">
                <CheckCircleIcon />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{pillar.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-muted">{pillar.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 3. PAIN POINTS & TAILORED SERVICES */}
        <section
          id="services"
          aria-labelledby="city-services-heading"
          className="px-4 py-10 sm:px-6 sm:py-14 lg:px-8 lg:py-16"
        >
          <div className="mx-auto max-w-6xl">
            <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-12">
              <div className="min-w-0 space-y-5">
                <h2
                  id="city-services-heading"
                  className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
                >
                  {location.servicesHeading}
                </h2>
                <p className="text-base leading-relaxed text-muted">
                  {location.servicesIntro}
                </p>
                <div className="overflow-hidden rounded-2xl border border-border bg-background-alt">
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
                    <p className="mt-1.5 text-sm leading-relaxed text-muted">
                      {location.localContextBody}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {location.serviceCards.map((service) => (
                  <article
                    key={service.id}
                    className="flex min-w-0 flex-col justify-between rounded-2xl border border-border bg-background p-5 transition-colors hover:border-primary"
                  >
                    <div>
                      <p className="text-xs font-medium text-muted">{service.prompt}</p>
                      <h3 className="mt-1 text-lg font-semibold text-foreground">
                        {service.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-muted">
                        {service.summary}
                      </p>
                    </div>
                    <div className="mt-4 pt-2">
                      <Link
                        href={quoteHref}
                        className="inline-flex min-h-11 items-center text-sm font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 transition-colors hover:text-secondary"
                      >
                        Get a {location.name} quote
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            </div>

            {/* 4. RECURRING 10% SAVINGS CALLOUT */}
            <div className="mt-8 rounded-2xl bg-foreground px-5 py-6 text-white sm:mt-10 sm:px-8 sm:py-8">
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
                  className="inline-flex min-h-12 w-full shrink-0 items-center justify-center rounded-full bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-secondary md:w-auto"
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
        <GoogleReviewsSection />

        {/* 7. HOW IT WORKS + TRANSPARENT PRICING */}
        <section
          id="how-it-works"
          aria-labelledby="city-how-it-works-heading"
          className="border-y border-border bg-background-alt px-4 py-10 sm:px-6 sm:py-14 lg:px-8"
        >
          <div className="mx-auto max-w-6xl">
            <div className="max-w-2xl">
              <h2
                id="city-how-it-works-heading"
                className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
              >
                Your next {location.name} clean, made simple
              </h2>
              <p className="mt-2 text-base text-muted">
                Every online quote shows your full estimate range with supplies included—never separate supply charges or surprise fees.
              </p>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-6">
              {HOW_IT_WORKS_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-2xl border border-border border-t-4 border-t-primary bg-background p-5"
                >
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-background-alt text-sm font-semibold text-foreground">
                    {item.step}
                  </span>
                  <h3 className="mt-3 text-lg font-semibold text-foreground">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted">{item.detail}</p>
                </div>
              ))}
            </div>

            <div className="mt-6">
              <Link
                href={quoteHref}
                className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-7 py-3 text-base font-semibold text-foreground transition-colors hover:bg-secondary sm:w-auto"
              >
                See my {location.name} estimate
              </Link>
            </div>
          </div>
        </section>

        {/* 8. LOCAL NEIGHBORHOODS & VERIFIED ZIP COVERAGE */}
        <section
          aria-labelledby="city-coverage-heading"
          className="px-4 py-10 sm:px-6 sm:py-14 lg:px-8"
        >
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-8 md:grid-cols-2 md:gap-10">
            <div className="min-w-0">
              <h2
                id="city-coverage-heading"
                className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
              >
                Areas we clean in {location.name}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted sm:text-base">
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

            <div className="min-w-0 rounded-2xl border border-border bg-background-alt/60 p-5 sm:p-6">
              <h3 className="text-lg font-semibold text-foreground">
                Verified {location.name} ZIP codes
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">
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
                className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
              >
                Questions about cleaning in {location.name}?
              </h2>
              <p className="mt-2 text-base text-muted">
                Not sure which service fits your home? Call or text us at{" "}
                <a
                  href={SITE_CONTACT.phoneHref}
                  className="font-medium text-foreground underline underline-offset-4 hover:text-secondary"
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
          <div className="mx-auto max-w-6xl space-y-8">
            <div className="rounded-2xl bg-foreground px-5 py-8 text-center text-white sm:px-10 sm:py-12">
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                Ready for a cleaner {location.name} home?
              </h2>
              <p className="mx-auto mt-3 max-w-xl text-base text-white/80">
                Request your personalized quote in under a minute. Supplies included, clear range upfront, and backed by our 24-Hour Make-It-Right Promise.
              </p>
              <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link
                  href={quoteHref}
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-8 py-3 text-base font-semibold text-foreground transition-colors hover:bg-secondary sm:w-auto"
                >
                  Get My Cleaning Quote
                </Link>
                <a
                  href={SITE_CONTACT.phoneHref}
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-full border border-white/35 px-7 py-3 text-base font-medium text-white transition-colors hover:border-white hover:bg-white/10 sm:w-auto"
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
                    className="inline-flex min-h-11 items-center rounded-full border border-border bg-background px-4 py-2 text-sm text-muted transition-colors hover:border-primary hover:text-foreground"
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
    </>
  );
}
