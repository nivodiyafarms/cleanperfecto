import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({
  booking: null as Record<string, unknown> | null,
  stripeUrls: [] as { success_url: string; cancel_url: string }[],
}));

vi.mock("@/lib/customer-portal/require-customer", () => ({
  requireCustomer: async () => ({ customerId: "customer-1" }),
}));
vi.mock("@/lib/config/payment-capabilities", () => ({ canCreateStripeSetup: () => true }));
vi.mock("@/lib/booking/supabase-booking-repository", () => ({
  createSupabaseBookingRepository: () => ({
    findBookingOrderById: async () => h.booking,
    getCustomerForStripe: async () => ({ id: "customer-1", stripeCustomerId: "cus_1" }),
    setCustomerStripeId: async () => {},
  }),
}));
vi.mock("@/lib/booking/stripe/customers", () => ({ resolveStripeCustomerId: async () => "cus_1" }));
vi.mock("@/lib/booking/stripe/client", () => ({
  getStripeClient: () => ({
    checkout: {
      sessions: {
        create: async (params: { success_url: string; cancel_url: string }) => {
          h.stripeUrls.push({ success_url: params.success_url, cancel_url: params.cancel_url });
          return { url: "https://checkout.stripe.test/cs_1" };
        },
      },
    },
  }),
}));

import { GET } from "./route";

const BOOKING_ID = "11111111-2222-3333-4444-555555555555";
const PREVIEW = "https://cleanperfecto-igjsnnc2d-nivodiyafarms-projects.vercel.app";

function req(origin: string) {
  return new NextRequest(`${origin}/booking/${BOOKING_ID}/add-card`);
}
const ctx = { params: Promise.resolve({ bookingOrderId: BOOKING_ID }) };

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
  h.stripeUrls = [];
  h.booking = {
    id: BOOKING_ID,
    customerId: "customer-1",
    bookingType: "normal",
    serviceAddressLine1: "1 Test Ave",
    serviceAddressLine2: null,
    serviceCity: "Frisco",
    serviceState: "TX",
    pricingSnapshot: { input: { zip: "75056" } },
  };
});

describe("GET /booking/[bookingOrderId]/add-card", () => {
  it("sends Stripe success/cancel URLs back to the Preview origin, not localhost", async () => {
    const res = await GET(req(PREVIEW), ctx);
    expect(res.headers.get("location")).toBe("https://checkout.stripe.test/cs_1");
    expect(h.stripeUrls).toEqual([{ success_url: `${PREVIEW}/booking/${BOOKING_ID}`, cancel_url: `${PREVIEW}/booking/${BOOKING_ID}` }]);
  });

  it("redirects back to the booking page on the Preview origin when the booking is not the customer's", async () => {
    h.booking = { ...(h.booking as object), customerId: "someone-else" };
    const res = await GET(req(PREVIEW), ctx);
    expect(res.headers.get("location")).toBe(`${PREVIEW}/booking/${BOOKING_ID}`);
    expect(res.headers.get("location")).not.toContain("localhost");
  });
});
