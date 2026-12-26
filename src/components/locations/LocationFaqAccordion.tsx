import type { LocationFaq } from "@/lib/locations/locations";

interface LocationFaqAccordionProps {
  faqs: readonly LocationFaq[];
}

/**
 * Accessible native <details> accordion — works with scripting disabled
 * and keeps every trigger at least 44px tall for mobile thumb reach.
 */
export default function LocationFaqAccordion({ faqs }: LocationFaqAccordionProps) {
  return (
    <div className="divide-y divide-border rounded-2xl border border-border bg-background">
      {faqs.map((faq) => (
        <details key={faq.question} className="group">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-left text-base font-semibold text-foreground transition-colors hover:bg-background-alt/60 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 break-words">{faq.question}</span>
            <span
              aria-hidden="true"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border text-lg leading-none font-normal text-muted transition-colors group-open:border-primary group-open:bg-primary/15 group-open:text-foreground"
            >
              <span className="group-open:hidden">+</span>
              <span className="hidden group-open:inline">&minus;</span>
            </span>
          </summary>
          <div className="px-5 pb-5 text-sm leading-relaxed text-muted sm:text-base">
            {faq.answer}
          </div>
        </details>
      ))}
    </div>
  );
}
