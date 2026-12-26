import Image from "next/image";
import Link from "next/link";

const SERVICE_ROWS = [
  {
    hint: "Need a weekly reset?",
    title: "Standard cleaning",
    detail: "Kitchen and bathroom upkeep, dusting, vacuuming and mopping.",
  },
  {
    hint: "Buildup getting out of hand?",
    title: "Deep cleaning",
    detail: "Tackle accumulated grease, soap scum, baseboards, edges and detailed surfaces.",
  },
  {
    hint: "Changing addresses?",
    title: "Move-in / move-out cleaning",
    detail: "Prepare an empty home or apartment for its next chapter.",
  },
  {
    hint: "Managing a business or rental?",
    title: "Commercial & Airbnb cleaning",
    detail: "A fresh workplace or guest-ready turnover, tailored to your property.",
  },
] as const;

/** Homepage services block reproduced from the Lewisville reference page, adapted to DFW. */
export default function HomeServices() {
  return (
    <section
      id="services"
      aria-labelledby="home-services-heading"
      className="scroll-mt-28 bg-background px-4 pt-10 pb-10 sm:px-6 sm:pt-14 sm:pb-14 lg:px-8 lg:pt-16 lg:pb-16"
    >
      <div className="mx-auto max-w-[1190px]">
        <div className="max-w-[560px]">
          <h2
            id="home-services-heading"
            className="text-[2rem] leading-[1.08] font-bold tracking-[-0.025em] text-foreground sm:text-[2.6rem] lg:text-[3rem]"
          >
            Make your DFW home a place to unwind.
          </h2>
          <p className="mt-4 text-[15px] leading-[1.6] text-[#506077] sm:text-base">
            Between work, family, and keeping up with everyday mess, your home can start to feel like another job. Whether you&apos;re settling into a new apartment, keeping up with a family home, or preparing a property for its next resident, we&apos;ll help you choose the right level of care.
          </p>
        </div>

        <div className="mt-7 grid grid-cols-1 gap-7 lg:mt-9 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-10">
          <figure className="relative m-0 aspect-[4/3.4] overflow-hidden rounded-[18px] bg-background-alt sm:aspect-[4/3] lg:aspect-auto lg:min-h-[440px]">
            <Image
              src="/images/reference-home.webp"
              alt="Bright, freshly cleaned open-plan home with a living area, kitchen and bathroom"
              fill
              sizes="(min-width: 1024px) 540px, 100vw"
              className="object-cover object-[center_45%]"
            />
            <figcaption className="absolute bottom-4 left-4 max-w-[calc(100%-2rem)] rounded-[10px] bg-[#133c40]/92 px-4 py-3 text-white sm:bottom-5 sm:left-5 sm:px-5 sm:py-3.5">
              <p className="text-[15px] font-semibold sm:text-base">Life is short. Spend it living.</p>
              <p className="mt-0.5 text-[13px] text-white/85 sm:text-sm">
                Let us take cleaning off your to-do list.
              </p>
            </figcaption>
          </figure>

          <ul className="m-0 flex list-none flex-col p-0 lg:justify-between">
            {SERVICE_ROWS.map((row, index) => (
              <li
                key={row.title}
                className={`flex items-center justify-between gap-4 py-5 ${
                  index === 0 ? "border-t border-border lg:border-t-0 lg:pt-1" : "border-t border-border"
                } ${index === SERVICE_ROWS.length - 1 ? "border-b border-border lg:border-b-0 lg:pb-1" : ""}`}
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-[#17696b]">{row.hint}</p>
                  <h3 className="mt-1 text-[1.15rem] font-bold tracking-tight text-foreground sm:text-[1.3rem]">
                    {row.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#506077]">{row.detail}</p>
                </div>
                <Link
                  href="/quote"
                  aria-label={`Get a quote for ${row.title}`}
                  className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold whitespace-nowrap text-[#17696b] underline decoration-[#17696b]/60 underline-offset-4 transition-colors hover:text-foreground"
                >
                  Get a quote
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-8 rounded-[18px] bg-[#133c40] px-5 py-6 text-white sm:mt-10 sm:px-8 sm:py-8 lg:px-10">
          <div className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-center md:gap-8">
            <div className="max-w-2xl min-w-0">
              <h3 className="text-[1.35rem] font-bold tracking-tight sm:text-[1.6rem]">
                Keep a clean home, week after week.
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-white/80 sm:text-base">
                Keep weekends for family, errands and time outdoors instead of catching up on chores. Choose weekly, biweekly or monthly visits.
              </p>
            </div>
            <Link
              href="/quote"
              className="inline-flex h-[52px] w-full shrink-0 items-center justify-center rounded-[8px] bg-primary px-6 text-[15px] font-semibold text-foreground transition-colors hover:bg-white md:w-auto"
            >
              Get a recurring quote
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
