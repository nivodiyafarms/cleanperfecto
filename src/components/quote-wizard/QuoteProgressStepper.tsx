export type QuoteStepNumber = 1 | 2 | 3 | 4;

export const QUOTE_STEPS: { step: QuoteStepNumber; title: string }[] = [
  { step: 1, title: "Home Details" },
  { step: 2, title: "Contact Info" },
  { step: 3, title: "Optional Extras" },
  { step: 4, title: "Estimate & Book" },
];

type StepState = "completed" | "current" | "pending";

function stateOf(step: QuoteStepNumber, current: QuoteStepNumber): StepState {
  if (step < current) return "completed";
  if (step === current) return "current";
  return "pending";
}

const STATUS_LABEL: Record<StepState, string> = {
  completed: "Completed",
  current: "In Progress",
  pending: "Pending",
};

function CheckIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-3.5 w-3.5 sm:h-4 sm:w-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 10.5l3.5 3.5 7.5-8" />
    </svg>
  );
}

/**
 * Horizontal 4-step progress stepper for the quote journey, in
 * CleanPerfecto's brand palette: completed = solid primary circle with a
 * check, current = primary ring around a secondary dot, pending = soft
 * muted circle. Connector lines are solid (completed), half-filled
 * (leaving the current step) or light (pending). Mobile-first: all four
 * steps fit on 360–390px wide phones with compact type.
 */
export default function QuoteProgressStepper({ current }: { current: QuoteStepNumber }) {
  return (
    <nav aria-label="Quote progress" className="mx-auto mb-8 w-full max-w-2xl" data-testid="quote-progress-stepper">
      <ol className="flex items-start">
        {QUOTE_STEPS.map(({ step, title }, index) => {
          const state = stateOf(step, current);
          const prevState = index > 0 ? stateOf(QUOTE_STEPS[index - 1].step, current) : null;
          // Connector to the left of this step: completed when the previous
          // step is completed, half when the previous step is current.
          const leftConnector =
            prevState === "completed" ? "bg-primary" : prevState === "current" ? "bg-gradient-to-r from-primary from-50% to-border to-50%" : "bg-border";
          const nextState = state;
          const rightConnector =
            nextState === "completed" ? "bg-primary" : nextState === "current" ? "bg-gradient-to-r from-primary from-50% to-border to-50%" : "bg-border";
          return (
            <li
              key={step}
              aria-current={state === "current" ? "step" : undefined}
              data-step={step}
              data-state={state}
              className="flex min-w-0 flex-1 flex-col items-center text-center"
            >
              <div className="flex w-full items-center">
                <span aria-hidden="true" className={`h-1 flex-1 rounded-full ${index === 0 ? "bg-transparent" : leftConnector}`} />
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full sm:h-8 sm:w-8 ${
                    state === "completed"
                      ? "bg-primary text-white"
                      : state === "current"
                        ? "border-2 border-primary bg-white ring-4 ring-primary/20"
                        : "bg-border/70"
                  }`}
                >
                  {state === "completed" ? <CheckIcon /> : state === "current" ? <span className="h-2.5 w-2.5 rounded-full bg-secondary" /> : null}
                </span>
                <span aria-hidden="true" className={`h-1 flex-1 rounded-full ${index === QUOTE_STEPS.length - 1 ? "bg-transparent" : rightConnector}`} />
              </div>
              <span className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-muted sm:text-xs">Step {step}</span>
              <span className={`mt-0.5 px-0.5 text-[11px] font-semibold leading-tight sm:text-sm ${state === "pending" ? "text-muted" : "text-foreground"}`}>
                {title}
              </span>
              <span
                className={`mt-0.5 text-[10px] sm:text-xs ${
                  state === "completed" ? "text-primary" : state === "current" ? "font-medium text-secondary" : "text-muted"
                }`}
              >
                {STATUS_LABEL[state]}
                <span className="sr-only">{`: ${title}`}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
