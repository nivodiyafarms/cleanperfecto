import Link from "next/link";

const STEPS = [
  {
    title: "Request your quote",
    detail: "Tell us about your DFW property and what needs cleaning.",
  },
  {
    title: "Confirm your clean",
    detail: "We confirm the service details, rate and scheduled date with you.",
  },
  {
    title: "Enjoy your space",
    detail: "We'll handle the agreed cleaning so you can focus on your day.",
  },
] as const;

function CheckIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-5 w-5 text-[#17696b]">
      <path
        d="m4.5 10.5 3.5 3.5 7.5-8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Homepage "How it works" reproduced from the Lewisville reference page, adapted to DFW. */
export default function HomeHowItWorks() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="home-how-it-works-heading"
      className="scroll-mt-28 bg-background-alt px-4 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20"
    >
      <div className="mx-auto max-w-[1190px]">
        <h2
          id="home-how-it-works-heading"
          className="text-[2rem] leading-[1.08] font-bold tracking-[-0.025em] text-foreground sm:text-[2.6rem] lg:text-[3rem]"
        >
          Your next clean, made simple.
        </h2>

        <ol className="mt-8 grid list-none grid-cols-1 gap-7 p-0 md:mt-10 md:grid-cols-3 md:gap-8">
          {STEPS.map((step, index) => (
            <li key={step.title} className="border-t-[3px] border-primary pt-5">
              <div className="flex items-center gap-2.5">
                <CheckIcon />
                <span className="sr-only">Step {index + 1}:</span>
                <h3 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">{step.title}</h3>
              </div>
              <p className="mt-2 text-[15px] leading-relaxed text-[#506077]">{step.detail}</p>
            </li>
          ))}
        </ol>

        <div className="mt-9">
          <Link
            href="/quote"
            className="inline-flex h-[52px] w-full items-center justify-center rounded-[8px] bg-primary px-7 text-[15px] font-semibold text-foreground transition-colors hover:bg-[#17696b] hover:text-white sm:w-auto"
          >
            Get my cleaning quote
          </Link>
        </div>
      </div>
    </section>
  );
}
