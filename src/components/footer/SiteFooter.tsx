import Image from "next/image";
import Link from "next/link";
import { SERVICES } from "@/lib/services";
import { SITE_CONTACT } from "@/lib/site-contact";

const FOOTER_POPULAR_LOCATIONS = [
  { href: "/locations/frisco", label: "Frisco" },
  { href: "/locations/lewisville", label: "Lewisville" },
  { href: "/locations/plano", label: "Plano" },
  { href: "/locations/celina", label: "Celina" },
  { href: "/locations/fort-worth", label: "Fort Worth" },
] as const;

export default function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-white/10 bg-foreground px-6 py-14 pb-28 sm:py-16 md:pb-16 lg:px-8">
      <div className="mx-auto grid max-w-7xl gap-10 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="inline-flex rounded-2xl bg-white p-3">
            <Image
              src="/brand/cleanperfecto-logo-full.png"
              alt="CleanPerfecto — Where Clean Meets Perfection"
              width={988}
              height={952}
              className="h-20 w-auto sm:h-24"
            />
          </div>
          <p className="mt-4 max-w-xs text-sm text-background/70">
            Professional residential and commercial cleaning across Dallas–Fort Worth, booked in minutes.
          </p>
        </div>

        <div>
          <p className="text-sm font-medium text-background">Services</p>
          <ul className="mt-3 space-y-1">
            {SERVICES.map((service) => (
              <li key={service.id}>
                <Link
                  href="/#services"
                  className="inline-flex min-h-11 items-center text-sm text-background/70 transition-colors hover:text-background"
                >
                  {service.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="text-sm font-medium text-background">Locations</p>
          <ul className="mt-3 space-y-1">
            {FOOTER_POPULAR_LOCATIONS.map((city) => (
              <li key={city.href}>
                <Link
                  href={city.href}
                  className="inline-flex min-h-11 items-center text-sm text-background/70 transition-colors hover:text-background"
                >
                  {city.label}, TX
                </Link>
              </li>
            ))}
            <li>
              <Link
                href="/locations"
                className="inline-flex min-h-11 items-center text-sm font-medium text-primary transition-colors hover:text-primary/85"
              >
                All 52 DFW locations
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <p className="text-sm font-medium text-background">Contact</p>
          <ul className="mt-3 space-y-1 text-sm text-background/70">
            <li>
              <a
                href={SITE_CONTACT.phoneHref}
                className="inline-flex min-h-11 items-center transition-colors hover:text-background"
              >
                {SITE_CONTACT.phoneDisplay}
              </a>
            </li>
            <li>
              <a
                href={SITE_CONTACT.emailHref}
                className="inline-flex min-h-11 items-center transition-colors hover:text-background"
              >
                {SITE_CONTACT.email}
              </a>
            </li>
          </ul>
        </div>
      </div>

      <nav aria-label="Legal" className="mx-auto mt-10 flex max-w-7xl flex-wrap gap-x-6 gap-y-2">
        <Link href="/locations" className="inline-flex min-h-11 items-center text-sm text-background/70 transition-colors hover:text-background">
          Locations
        </Link>
        <Link href="/privacy" className="inline-flex min-h-11 items-center text-sm text-background/70 transition-colors hover:text-background">
          Privacy Policy
        </Link>
        <Link href="/terms" className="inline-flex min-h-11 items-center text-sm text-background/70 transition-colors hover:text-background">
          Terms of Service
        </Link>
        <Link href="/rewards" className="inline-flex min-h-11 items-center text-sm text-background/70 transition-colors hover:text-background">
          Offers & Rewards
        </Link>
        <Link href="/add-ons" className="inline-flex min-h-11 items-center text-sm text-background/70 transition-colors hover:text-background">
          Add-ons
        </Link>
      </nav>

      <p className="mx-auto mt-4 max-w-7xl text-sm text-background/50">
        &copy; {year} CleanPerfecto. All rights reserved.
      </p>
    </footer>
  );
}
