import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ role: "owner_admin", resolve: vi.fn() }));
vi.mock("@/lib/admin/require-admin", () => ({
  AdminUnauthorizedError: class extends Error {},
  requireAdmin: async () => ({ adminUserId: "session-admin", role: h.role }),
}));
vi.mock("@/lib/booking/resolve-payment-review", () => ({ resolvePaymentReview: h.resolve }));
vi.mock("@/lib/booking/stripe/client", () => ({ getStripeClient: () => ({}) }));
vi.mock("@/lib/booking/supabase-booking-repository", () => ({ createSupabaseBookingRepository: () => ({}) }));
vi.mock("@/lib/consent/consent-repository", () => ({ createSupabaseConsentRepository: () => ({}) }));
vi.mock("@/lib/instant-quote/supabase-agreed-quote-invitation-repository", () => ({ createSupabaseAgreedQuoteInvitationRepository: () => ({}) }));
vi.mock("@/lib/payments/visit-payment-gateway", () => ({ createStripeVisitPaymentGateway: () => ({}) }));
vi.mock("@/lib/scheduling/supabase-scheduling-repository", () => ({ createSupabaseSchedulingRepository: () => ({}) }));

import { PaymentReviewResolutionRefused } from "@/lib/booking/verify-payment-review-resolution";
import { POST } from "./route";

const body = { paymentAttemptId: "a1", resolutionType: "payment_verified", reason: "Checked", adminUserId: "spoofed" };
const post = (payload: unknown = body, headers: Record<string, string> = {}) =>
  POST(new NextRequest("https://example.com/admin/payment-reviews/resolve", {
    method: "POST", body: JSON.stringify(payload), headers: { origin: "https://example.com", "content-type": "application/json", ...headers },
  }));

beforeEach(() => {
  h.role = "owner_admin";
  h.resolve.mockReset().mockResolvedValue({ resolutionId: "r1", fulfillment: "fulfilled" });
});

describe("POST /admin/payment-reviews/resolve", () => {
  it("uses the signed-in owner's identity", async () => {
    expect((await post()).status).toBe(200);
    expect(h.resolve.mock.calls[0][2]).toMatchObject({ adminUserId: "session-admin", adminRole: "owner_admin" });
  });

  it("rejects non-owners, other origins and malformed requests", async () => {
    expect((await post(body, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(body, { "content-type": "text/plain" })).status).toBe(415);
    expect((await post({ ...body, resolutionType: "toString" })).status).toBe(400);
    expect((await post({ ...body, resolutionType: "payment_refunded" })).status).toBe(400);
    h.role = "operations";
    expect((await post()).status).toBe(403);
    expect(h.resolve).not.toHaveBeenCalled();
  });

  it("reports refusals and pending fulfillment", async () => {
    h.resolve.mockRejectedValueOnce(new PaymentReviewResolutionRefused("nope"));
    expect((await post()).status).toBe(409);
    h.resolve.mockResolvedValueOnce({ resolutionId: "r1", fulfillment: "pending" });
    expect((await post()).status).toBe(202);
  });
});
