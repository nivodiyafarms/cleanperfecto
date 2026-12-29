import { formatMoney } from "@/lib/admin/format";
import type { AdminPricingBreakdown as Breakdown } from "@/lib/admin/financial-visibility";

interface AdminPricingBreakdownProps {
  breakdown: Breakdown;
  /** Start collapsed (default true). */
  defaultOpen?: boolean;
}

/**
 * Collapsed "How this price was calculated — Admin only".
 * Renders saved pricing_snapshot components in calculation order.
 * Never shown to customers.
 */
export function AdminPricingBreakdownPanel({
  breakdown,
  defaultOpen = false,
}: AdminPricingBreakdownProps) {
  return (
    <details className="mt-4 rounded-xl border border-border bg-background-alt p-3" open={defaultOpen}>
      <summary className="cursor-pointer text-sm font-semibold text-foreground">
        How this price was calculated — Admin only
      </summary>

      {breakdown.missingSnapshot ? (
        <p className="mt-3 text-sm text-muted">
          No saved pricing snapshot is available for an internal breakdown.
        </p>
      ) : (
        <dl className="mt-3 space-y-1 text-sm">
          {breakdown.lines.map((line) => (
            <div key={line.key} className="flex flex-wrap items-center justify-between gap-x-2">
              <dt
                className={
                  line.sign === "info" && (line.key === "internal_calculated_total" || line.key === "customer_booking_price")
                    ? "font-medium text-foreground"
                    : "text-muted"
                }
              >
                {line.label}
              </dt>
              <dd
                className={
                  line.sign === "subtract"
                    ? "text-emerald-700"
                    : line.sign === "info" &&
                        (line.key === "internal_calculated_total" || line.key === "customer_booking_price")
                      ? "font-semibold text-foreground"
                      : "text-foreground"
                }
              >
                {line.sign === "subtract" ? "−" : line.sign === "add" && line.key !== "pre_discount_total" ? "+" : ""}
                {formatMoney(line.amount)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </details>
  );
}
