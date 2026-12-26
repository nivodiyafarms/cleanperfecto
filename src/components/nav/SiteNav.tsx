import Link from "next/link";
import BrandLogo from "@/components/brand/BrandLogo";
import { PRIMARY_NAV_LINKS, SITE_LOGO_HREF } from "@/lib/site-nav";
import { SITE_CONTACT } from "@/lib/site-contact";
import { REWARDS_PAGE_HREF } from "@/lib/referrals/copy";

interface SiteNavProps {
  /** When true, renders the slim dark-teal first-cleaning offer bar above the nav. */
  showOfferAnnouncement?: boolean;
  /** Optional override for the header quote CTA href (e.g. "/quote?city=Lewisville"). */
  quoteHref?: string;
  /** Optional compact desktop phone number link beside the quote button. */
  showDesktopPhone?: boolean;
}

export default function SiteNav({
  showOfferAnnouncement = false,
  quoteHref = "/quote",
  showDesktopPhone = false,
}: SiteNavProps) {
  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-border bg-background/95 backdrop-blur-md">
      {showOfferAnnouncement && (
        <div className="bg-[#133c40] px-4 py-2 text-center text-xs text-white sm:text-[13px]">
          <span className="font-medium text-white/90">New to CleanPerfecto?</span>{" "}
          <Link
            href={REWARDS_PAGE_HREF}
            className="font-semibold text-white underline underline-offset-4 transition-colors hover:text-primary"
          >
            See your first-cleaning offer
          </Link>
        </div>
      )}

      <nav
        aria-label="Primary"
        className="relative mx-auto flex max-w-[1190px] items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-3.5 lg:px-8"
      >
        <a href={SITE_LOGO_HREF} className="shrink-0">
          <BrandLogo id="cp-logo-nav" />
        </a>

        <div className="hidden items-center gap-7 text-sm text-muted lg:flex">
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
          {showDesktopPhone && (
            <a
              href={SITE_CONTACT.phoneHref}
              className="hidden items-center text-sm font-semibold text-foreground transition-colors hover:text-secondary xl:inline-flex"
            >
              (469) 645-8753
            </a>
          )}

          <details className="lg:hidden">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-lg px-3 text-sm font-medium text-foreground transition-colors hover:bg-background-alt [&::-webkit-details-marker]:hidden">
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
                  href={quoteHref}
                  className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-[8px] bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-secondary"
                >
                  Get My Cleaning Quote
                </Link>
              </div>
            </div>
          </details>

          <Link
            href={quoteHref}
            className="hidden min-h-11 items-center justify-center rounded-[8px] bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-secondary md:inline-flex"
          >
            Get My Cleaning Quote
          </Link>
        </div>
      </nav>
    </header>
  );
}
