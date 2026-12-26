import Link from "next/link";
import BrandLogo from "@/components/brand/BrandLogo";
import { SITE_CONTACT } from "@/lib/site-contact";

const FOOTER_LOCATIONS = [
  { href: "/locations/lewisville", label: "Lewisville, TX" },
  { href: "/locations/frisco", label: "Frisco, TX" },
  { href: "/locations/plano", label: "Plano, TX" },
  { href: "/locations/celina", label: "Celina, TX" },
  { href: "/locations/fort-worth", label: "Fort Worth, TX" },
] as const;

const linkClass =
  "inline-flex min-h-9 items-center text-sm text-[#506077] transition-colors hover:text-foreground";

export default function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-border bg-background-alt px-4 pt-12 pb-28 sm:px-6 sm:pt-14 md:pb-12 lg:px-8">
      <div className="mx-auto grid max-w-[1190px] gap-9 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
        <div>
          <Link href="/" className="inline-flex" aria-label="CleanPerfecto home">
            <BrandLogo id="cp-logo-footer" />
          </Link>
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-[#506077]">
            Professional residential and commercial cleaning across the Dallas–Fort Worth (DFW) area.
          </p>
        </div>

        <nav aria-label="Footer locations">
          <p className="text-sm font-semibold text-foreground">Locations</p>
          <ul className="mt-3 space-y-0.5">
            {FOOTER_LOCATIONS.map((city) => (
              <li key={city.href}>
                <Link href={city.href} className={linkClass}>
                  {city.label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/locations" className={linkClass}>
                All locations
              </Link>
            </li>
          </ul>
        </nav>

        <div>
          <p className="text-sm font-semibold text-foreground">Contact us</p>
          <ul className="mt-3 space-y-0.5">
            <li>
              <a href={SITE_CONTACT.phoneHref} className={linkClass}>
                (469) 645-8753
              </a>
            </li>
            <li>
              <a href={SITE_CONTACT.emailHref} className={linkClass}>
                {SITE_CONTACT.email}
              </a>
            </li>
            <li>
              <Link href="/quote" className={linkClass}>
                Request a cleaning quote
              </Link>
            </li>
            <li>
              <Link href="/rewards" className={linkClass}>
                Offers & Rewards
              </Link>
            </li>
            <li>
              <Link href="/add-ons" className={linkClass}>
                Add-ons
              </Link>
            </li>
          </ul>
        </div>
      </div>

      <div className="mx-auto mt-10 flex max-w-[1190px] flex-col gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-[#506077]">&copy; {year} CleanPerfecto LLC.</p>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-6 gap-y-1">
          <Link href="/privacy" className={linkClass + " underline underline-offset-4"}>
            Privacy Policy
          </Link>
          <Link href="/terms" className={linkClass + " underline underline-offset-4"}>
            Terms of Service
          </Link>
        </nav>
      </div>
    </footer>
  );
}
