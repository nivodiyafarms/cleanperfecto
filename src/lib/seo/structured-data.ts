import type { PublishedLocation } from "@/lib/locations/locations";
import { SITE_CONTACT } from "@/lib/site-contact";
import { HOMEPAGE_FAQS } from "@/lib/landing/home-faq";
import { canonicalUrl, SITE_URL } from "./site-url";

export const BUSINESS_ENTITY_ID = `${SITE_URL}/#business` as const;

const BUSINESS_LOGO_URL = `${SITE_URL}/brand/cleanperfecto-logo-full.png`;
const BUSINESS_IMAGE_URL = `${SITE_URL}/images/cleanperfecto-hero-poster.webp`;

/**
 * Single canonical Service-Area LocalBusiness entity for CleanPerfecto.
 * Deliberately omits any streetAddress because CleanPerfecto is a DFW
 * service-area business without public walk-in city offices.
 */
export function buildLocalBusinessEntity(areaServed?: string | readonly string[]) {
  return {
    "@type": "LocalBusiness",
    "@id": BUSINESS_ENTITY_ID,
    name: "CleanPerfecto",
    url: SITE_URL,
    telephone: "+1-469-645-8753",
    email: SITE_CONTACT.email,
    logo: BUSINESS_LOGO_URL,
    image: BUSINESS_IMAGE_URL,
    areaServed: areaServed ?? "Dallas–Fort Worth, TX",
  };
}

export function buildHomepageJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      buildLocalBusinessEntity("Dallas–Fort Worth, TX"),
      {
        "@type": "FAQPage",
        mainEntity: HOMEPAGE_FAQS.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.answer,
          },
        })),
      },
    ],
  };
}

export function buildLocationsHubJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      buildLocalBusinessEntity("Dallas–Fort Worth, TX"),
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: SITE_URL,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Locations",
            item: canonicalUrl("/locations"),
          },
        ],
      },
    ],
  };
}

export function buildLocationPageJsonLd(location: PublishedLocation) {
  const pageUrl = canonicalUrl(`/locations/${location.slug}`);
  const cityLabel = `${location.name}, ${location.state}`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      buildLocalBusinessEntity([cityLabel, "Dallas–Fort Worth, TX"]),
      {
        "@type": "Service",
        name: `House Cleaning in ${cityLabel}`,
        serviceType: [
          "Standard House Cleaning",
          "Deep Cleaning",
          "Move-In / Move-Out Cleaning",
          "Commercial & Airbnb Cleaning",
        ],
        provider: {
          "@id": BUSINESS_ENTITY_ID,
        },
        areaServed: {
          "@type": "City",
          name: location.name,
          containedInPlace: {
            "@type": "State",
            name: "Texas",
          },
        },
        url: pageUrl,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: SITE_URL,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Locations",
            item: canonicalUrl("/locations"),
          },
          {
            "@type": "ListItem",
            position: 3,
            name: cityLabel,
            item: pageUrl,
          },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: location.faqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.answer,
          },
        })),
      },
    ],
  };
}
