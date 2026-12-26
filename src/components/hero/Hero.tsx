import { connection } from "next/server";
import Image from "next/image";
import Link from "next/link";
import { SITE_CONTACT } from "@/lib/site-contact";
import FirstCleaningOfferBadge from "./FirstCleaningOfferBadge";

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

export default async function Hero() {
  await connection();
  const nowIso = new Date().toISOString();

  return (
    <section
      id="hero"
      className="bg-background px-4 pt-3 pb-4 sm:px-6 sm:pt-5 lg:px-8"
    >
      <div className="mx-auto max-w-[1190px]">
        <div className="relative overflow-hidden rounded-[18px] bg-background-alt">
          {/* Mobile hero photo — vivid clean living room fading smoothly into light-wash card */}
          <div className="relative h-44 w-full overflow-hidden md:hidden">
            <Image
              src="/images/cleanperfecto-hero-poster.webp"
              alt="Clean living room and kitchen cleaned by CleanPerfecto across DFW"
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

          {/* Desktop hero photo — starts around 36% width, fades quickly, vivid across right half */}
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
          <div className="relative z-10 px-5 pt-2 pb-6 sm:px-8 sm:pt-4 sm:pb-8 md:flex md:min-h-[470px] md:flex-col md:justify-center md:px-10 md:py-14 lg:min-h-[500px] lg:px-12 lg:py-16">
            <div className="max-w-[540px]">
              <h1 className="break-words text-[2.15rem] leading-[1.04] font-bold tracking-[-0.03em] text-foreground sm:text-[3rem] lg:text-[4.15rem]">
                From lived-in to
                <br />
                perfectly clean.
              </h1>

              <p className="mt-4 max-w-[400px] text-[15px] leading-[1.55] text-[#506077] sm:mt-5 sm:text-[17px]">
                Professional cleaning for homes, Airbnbs, offices, restaurants,
                and more across DFW.
              </p>

              <div className="mt-5 flex flex-col gap-2.5 sm:mt-6 sm:flex-row sm:items-center sm:gap-3">
                <Link
                  href="/quote"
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

        {/* Crisp 3-item checkmark trust strip */}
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

        {/* Live first-cleaning offer & referral strip */}
        <div className="mt-5 flex justify-center">
          <FirstCleaningOfferBadge nowIso={nowIso} variant="homepage" />
        </div>
      </div>
    </section>
  );
}
