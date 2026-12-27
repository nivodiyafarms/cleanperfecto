import { SITE_CONTACT } from "@/lib/site-contact";
import { HOMEPAGE_FAQS } from "@/lib/landing/home-faq";

/** Homepage FAQ reproduced from the Lewisville reference page, adapted to DFW. */
export default function HomeFaq() {
  return (
    <section
      id="faq"
      aria-labelledby="home-faq-heading"
      className="scroll-mt-28 bg-background px-4 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20"
    >
      <div className="mx-auto grid max-w-[1190px] grid-cols-1 gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-14">
        <div className="min-w-0">
          <h2
            id="home-faq-heading"
            className="text-[2rem] leading-[1.08] font-bold tracking-[-0.025em] text-foreground sm:text-[2.6rem] lg:text-[3rem]"
          >
            Questions about cleaning across DFW?
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-[#506077] sm:text-base">
            Not sure which service fits your home? Call or text us.
          </p>
          <a
            href={SITE_CONTACT.phoneHref}
            className="mt-2 inline-flex min-h-11 items-center text-[15px] font-semibold text-[#17696b] underline underline-offset-4 transition-colors hover:text-foreground"
          >
            (469) 645-8753
          </a>
        </div>

        <div className="min-w-0 border-t border-border">
          {HOMEPAGE_FAQS.map((faq) => (
            <details key={faq.question} className="group border-b border-border">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 text-left text-base font-semibold text-foreground sm:text-lg [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 break-words">{faq.question}</span>
                <span aria-hidden="true" className="shrink-0 text-2xl leading-none font-light text-[#17696b]">
                  <span className="group-open:hidden">+</span>
                  <span className="hidden group-open:inline">&minus;</span>
                </span>
              </summary>
              <p className="pb-5 text-[15px] leading-relaxed text-[#506077]">{faq.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
