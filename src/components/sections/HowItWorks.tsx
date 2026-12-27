import Link from "next/link";

const STEPS = [
  {
    step: "1",
    title: "Request your quote",
    detail: "Tell us about your space, service needs, and preferred date.",
  },
  {
    step: "2",
    title: "Confirm your scope and rate",
    detail: "We confirm the cleaning scope, final rate, and service date.",
  },
  {
    step: "3",
    title: "We clean, you relax",
    detail: "Our cleaning team completes the agreed cleaning scope.",
  },
];

export default function HowItWorks() {
  return (
    <section
      id="how-it-works"
      className="border-y border-border bg-background-alt px-4 py-12 sm:px-6 sm:py-14 lg:px-8 lg:py-16"
    >
      <div className="mx-auto max-w-[1190px]">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            How it works
          </h2>
          <p className="mt-3 text-base text-[#506077] sm:text-lg">
            Three simple steps from booking to a perfectly clean space.
          </p>
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-3 sm:gap-6">
          {STEPS.map((item) => (
            <div
              key={item.step}
              className="rounded-[18px] border border-border border-t-4 border-t-primary bg-white p-6"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-background-alt text-sm font-semibold text-foreground">
                {item.step}
              </span>
              <h3 className="mt-4 text-lg font-semibold text-foreground">
                {item.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#506077]">
                {item.detail}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-7">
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
