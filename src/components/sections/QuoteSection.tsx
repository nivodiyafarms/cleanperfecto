import { SITE_CONTACT } from "@/lib/site-contact";
import QuoteForm from "./QuoteForm";

export default function QuoteSection() {
  return (
    <section
      id="quote-form"
      className="px-4 pt-8 pb-16 sm:px-6 sm:pt-10 sm:pb-20 lg:px-8 lg:pt-12 lg:pb-24"
    >
      <div className="mx-auto max-w-[1190px] rounded-[18px] bg-[#133c40] px-5 py-8 sm:px-10 sm:py-12">
        <div className="mx-auto max-w-3xl">
          <div className="text-center text-white">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Make a clean home your next plan.
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-base text-white/85 sm:text-lg">
              Tell us about your space and we&apos;ll follow up with personalized pricing.
            </p>
            <p className="mx-auto mt-2 max-w-xl text-sm text-white/75">
              Pricing depends on property size, condition, service type, and
              frequency. Prefer to talk? Call or text{" "}
              <a
                href={SITE_CONTACT.phoneHref}
                className="font-semibold text-primary underline underline-offset-4 transition-colors hover:text-white"
              >
                {SITE_CONTACT.phoneDisplay}
              </a>
              .
            </p>
          </div>

          <div className="mt-8 rounded-[18px] bg-white p-5 sm:p-8">
            <QuoteForm />
          </div>
        </div>
      </div>
    </section>
  );
}
