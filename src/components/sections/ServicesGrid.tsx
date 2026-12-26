import Link from "next/link";
import { SERVICES } from "@/lib/services";

export default function ServicesGrid() {
  return (
    <section
      id="service-details"
      className="bg-background px-4 py-12 sm:px-6 sm:py-14 lg:px-8 lg:py-16"
    >
      <div className="mx-auto max-w-[1190px]">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Services
          </h2>
          <p className="mt-3 text-base text-[#506077] sm:text-lg">
            Clear ways to keep your DFW space clean — whatever the occasion.
          </p>
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {SERVICES.map((service) => (
            <div
              key={service.id}
              className="flex flex-col justify-between rounded-[18px] border border-border bg-white p-6 transition-colors hover:border-primary"
            >
              <div>
                <h3 className="text-lg font-semibold text-foreground">
                  {service.name}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#506077]">
                  {service.description}
                </p>
                <ul className="mt-4 space-y-2">
                  {service.included.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2 text-sm text-[#506077]"
                    >
                      <span aria-hidden="true" className="mt-0.5 text-[#17696b]">
                        &bull;
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                {service.id === "move" ? (
                  <p className="mt-4 text-xs leading-relaxed text-[#506077]">
                    Choose Basic, or upgrade to Complete with fridge, oven and
                    cabinet interior cleaning for an additional package charge.
                  </p>
                ) : null}
              </div>
              <div className="mt-5 pt-2">
                <Link
                  href="/quote"
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-[#17696b] underline underline-offset-4 transition-colors hover:text-foreground"
                >
                  Get a quote
                </Link>
              </div>
            </div>
          ))}
        </div>

        {/* Sharp dark-teal recurring callout banner matching reference */}
        <div className="mt-8 rounded-[18px] bg-[#133c40] px-6 py-7 text-white sm:px-8 sm:py-8">
          <div className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-center">
            <div className="max-w-2xl">
              <h3 className="text-xl font-bold tracking-tight sm:text-2xl">
                Keep a clean home, week after week.
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-white/80 sm:text-base">
                Keep weekends for family, errands, and time outdoors instead of catching up on chores. Choose weekly, biweekly, or monthly visits and save 10% on 6+ recurring cleanings.
              </p>
            </div>
            <Link
              href="/quote"
              className="inline-flex h-[52px] w-full shrink-0 items-center justify-center rounded-[8px] bg-primary px-6 text-[15px] font-semibold text-foreground transition-colors hover:bg-secondary md:w-auto"
            >
              Get a recurring quote
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
