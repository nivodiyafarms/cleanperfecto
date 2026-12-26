import Link from "next/link";
import { getPublishedLocations } from "@/lib/locations/locations";

const FEATURED_SLUGS = ["frisco", "plano", "lewisville", "fort-worth"] as const;

/** Final dark quote banner plus a compact DFW locations line, from the Lewisville reference page. */
export default function HomeFinalCta() {
  const published = getPublishedLocations();
  const featured = FEATURED_SLUGS.map((slug) => published.find((loc) => loc.slug === slug)).filter(
    (loc): loc is (typeof published)[number] => Boolean(loc),
  );

  return (
    <section id="quote" aria-labelledby="home-final-cta-heading" className="scroll-mt-28 bg-background px-4 pt-2 pb-10 sm:px-6 sm:pb-12 lg:px-8">
      <div className="mx-auto max-w-[1190px]">
        <div className="rounded-[18px] bg-[#133c40] px-5 py-8 text-white sm:px-10 sm:py-12 lg:px-12 lg:py-14">
          <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center md:gap-10">
            <div className="min-w-0 max-w-[620px]">
              <h2
                id="home-final-cta-heading"
                className="text-[2rem] leading-[1.08] font-bold tracking-[-0.025em] sm:text-[2.6rem] lg:text-[3rem]"
              >
                Make a clean home your next plan.
              </h2>
              <p className="mt-4 text-[15px] leading-relaxed text-white/85 sm:text-lg">
                Request a personalized quote for your DFW property today.
              </p>
            </div>
            <Link
              href="/quote"
              className="inline-flex h-[52px] w-full shrink-0 items-center justify-center rounded-[8px] bg-primary px-7 text-[15px] font-semibold text-foreground transition-colors hover:bg-white md:w-auto"
            >
              Get my cleaning quote
            </Link>
          </div>
        </div>

        <nav aria-label="DFW locations" className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-1 text-[15px] text-[#506077]">
          <span>DFW locations:</span>
          {featured.map((loc) => (
            <Link
              key={loc.slug}
              href={`/locations/${loc.slug}`}
              className="inline-flex min-h-11 items-center text-foreground underline underline-offset-4 transition-colors hover:text-[#17696b]"
            >
              {loc.name}
            </Link>
          ))}
          <Link
            href="/locations"
            className="inline-flex min-h-11 items-center font-semibold text-foreground underline underline-offset-4 transition-colors hover:text-[#17696b]"
          >
            See all locations
          </Link>
        </nav>
      </div>
    </section>
  );
}
