import Link from "next/link";
import BrandLogo from "@/components/brand/BrandLogo";
import { PRIMARY_NAV_LINKS, SITE_LOGO_HREF } from "@/lib/site-nav";

export default function SiteNav() {
  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-border bg-background/80 backdrop-blur-md">
      <nav
        aria-label="Primary"
        className="relative mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 lg:px-8"
      >
        <a href={SITE_LOGO_HREF} className="shrink-0">
          <BrandLogo id="cp-logo-nav" />
        </a>

        <div className="hidden items-center gap-8 text-sm text-muted lg:flex">
          {PRIMARY_NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="transition-colors hover:text-foreground"
            >
              {link.label}
            </a>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <details className="lg:hidden">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-full px-3 text-sm font-medium text-foreground transition-colors hover:bg-background-alt [&::-webkit-details-marker]:hidden">
              Menu
            </summary>
            <div className="absolute inset-x-0 top-full border-b border-border bg-background px-6 py-4 shadow-sm">
              <div className="flex flex-col">
                {PRIMARY_NAV_LINKS.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    className="inline-flex min-h-11 items-center text-sm font-medium text-foreground transition-colors hover:text-secondary"
                  >
                    {link.label}
                  </a>
                ))}
                <Link
                  href="/quote"
                  className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-secondary"
                >
                  Get My Cleaning Quote
                </Link>
              </div>
            </div>
          </details>

          <Link
            href="/quote"
            className="hidden min-h-11 items-center justify-center rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-secondary md:inline-flex"
          >
            Get My Cleaning Quote
          </Link>
        </div>
      </nav>
    </header>
  );
}
