import Link from "next/link";
import { getPublishedLocations } from "@/lib/locations/locations";

export default function ServiceArea() {
  const featuredCities = getPublishedLocations();

  return (
    <section
      id="service-area"
      aria-labelledby="service-area-heading"
      className="px-6 py-10 sm:py-12 lg:px-8 lg:py-14"
    >
      <div className="mx-auto max-w-4xl text-center">
        <h2
          id="service-area-heading"
          className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl"
        >
          Proudly Serving DFW
        </h2>
        <p className="mt-4 text-base text-muted sm:text-lg">
          Serving Frisco, Lewisville, Plano, Celina, Prosper, Fort Worth, and
          communities across Dallas–Fort Worth. Explore your city or check availability for your address.
        </p>

        <ul className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          {featuredCities.map((city) => (
            <li key={city.slug}>
              <Link
                href={`/locations/${city.slug}`}
                className="inline-flex min-h-11 items-center rounded-full border border-border bg-background-alt px-4 py-2 text-sm font-medium text-foreground transition-colors hover:border-primary hover:bg-primary/10"
              >
                {city.name}
              </Link>
            </li>
          ))}
        </ul>

        <div className="mt-6">
          <Link
            href="/locations"
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-foreground/20 px-6 py-2.5 text-sm font-medium text-foreground transition-colors hover:border-primary hover:bg-background-alt"
          >
            View all 52 DFW locations
          </Link>
        </div>
      </div>
    </section>
  );
}
