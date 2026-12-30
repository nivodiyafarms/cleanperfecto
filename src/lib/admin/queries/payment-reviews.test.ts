import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const h = vi.hoisted(() => ({ role: "owner_admin" as string | null, filters: [] as unknown[][], queried: 0 }));

vi.mock("@/lib/admin/require-admin", () => ({
  requireAdmin: async () => {
    if (!h.role) throw new Error("unauthorized");
    return { role: h.role };
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => {
    h.queried++;
    const row = {
      id: "a1", booking_order_id: "b1", mode: "payment", amount: "600.00", currency: "usd",
      review_reason_code: "amount_mismatch", received_amount: "540.00", received_tax: "40.00", received_currency: "usd",
      received_at: "2026-12-20T18:00:00Z", stripe_payment_intent_id: "pi_123", stripe_checkout_session_id: "cs_1",
      booking_orders: { quote_request_id: "q1", status: "awaiting_payment", quote_requests: { name: "Jamie" } },
    };
    const q: Record<string, unknown> = {};
    for (const m of ["select", "not", "order", "limit"]) q[m] = () => q;
    q.eq = (...args: unknown[]) => { h.filters.push(args); return q; };
    q.then = (resolve: (v: unknown) => void) => resolve({ data: [row], error: null });
    return { from: () => q };
  },
}));
const quote = { id: "q1", name: "Jamie", email: null, phone: null, status: "Not booked", cleaningType: "standard", serviceId: null, amount: 150, createdAt: "2026-12-20T17:00:00Z", bookings: [], pricingSnapshot: null };
vi.mock("@/lib/admin/queries/quotes", () => ({
  listAdminQuotes: async () => ({ items: [quote], total: 1, page: 1, totalPages: 1 }),
  getAdminQuoteDetail: async () => quote,
}));

import AdminQuotesPage from "@/app/admin/(protected)/quotes/page";
import AdminQuoteDetailPage from "@/app/admin/(protected)/quotes/[quoteId]/page";
import { listAdminPaymentReviews } from "./payment-reviews";

beforeEach(() => { h.role = "owner_admin"; h.filters = []; h.queried = 0; });

describe("admin payment reviews", () => {
  it("warns on the Quotes list and marks the affected quote", async () => {
    const html = renderToStaticMarkup(await AdminQuotesPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("1 held checkout");
    expect(html).toContain("/admin/quotes?review=1");
    expect(html.match(/Payment review required/g)!.length).toBe(3);
  });

  it("filters to held payments, including bookings awaiting payment", async () => {
    const html = renderToStaticMarkup(await AdminQuotesPage({ searchParams: Promise.resolve({ review: "1" }) }));
    expect(html).toContain("/admin/quotes/q1");
    expect(html).toContain("awaiting_payment");
  });

  it("shows the payment details on the quote page", async () => {
    const html = renderToStaticMarkup(await AdminQuoteDetailPage({ params: Promise.resolve({ quoteId: "q1" }) }));
    for (const text of ["Payment review required", "$600.00 before tax", "$540.00", "Payment date", "Subtotal does not match", "pi_123"]) {
      expect(html).toContain(text);
    }
    expect(h.filters).toContainEqual(["booking_orders.quote_request_id", "q1"]);
  });

  it("never reads payment data without authorization", async () => {
    h.role = "unknown";
    expect(await listAdminPaymentReviews()).toEqual([]);
    h.role = null;
    await expect(listAdminPaymentReviews()).rejects.toThrow("unauthorized");
    expect(h.queried).toBe(0);
  });
});
