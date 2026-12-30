import { beforeEach, describe, expect, it, vi } from "vitest";

// Same mocking convention as src/lib/scheduling/supabase-scheduling-repository.test.ts:
// mock the admin client factory, never a real Supabase connection.
const fromMock = vi.fn();
const rpcMock = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(() => ({ from: fromMock, rpc: rpcMock })),
}));
vi.mock("@/lib/instant-quote/supabase-repository", () => ({
  createSupabaseInstantQuoteRepository: vi.fn(() => ({})),
}));

const { createSupabaseBookingRepository } = await import("./supabase-booking-repository");

interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}

function makeBuilder(result: QueryResult) {
  const builder: Record<string, unknown> = {};
  const chain = () => builder;
  builder.select = vi.fn(chain);
  builder.eq = vi.fn(chain);
  builder.maybeSingle = vi.fn(() => Promise.resolve(result));
  return builder;
}

describe("createSupabaseBookingRepository findBookingOrderById", () => {
  beforeEach(() => {
    fromMock.mockReset();
  });

  // Regression: a booking_orders.id is a Postgres `uuid` column. Passing a
  // malformed (non-UUID) id through to .eq() makes Postgres raise "invalid
  // input syntax for type uuid" — a genuine query error that the lookup
  // rethrows, surfacing as an unhandled 500 on /booking/[bookingOrderId]
  // instead of a graceful not-found. A malformed id can never match any
  // row regardless of what's in the table, so it must short-circuit to
  // null before ever reaching the database.
  it("returns null for a malformed (non-UUID) id without querying the database at all", async () => {
    const repo = createSupabaseBookingRepository();
    const result = await repo.findBookingOrderById("launch-verification-probe-nonexistent-id");

    expect(result).toBeNull();
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("queries normally for a validly-shaped UUID that simply doesn't exist, returning null from the real not-found result", async () => {
    const builder = makeBuilder({ data: null, error: null });
    fromMock.mockImplementation((table: string) => {
      if (table === "booking_orders") return builder;
      throw new Error(`unexpected table ${table}`);
    });

    const repo = createSupabaseBookingRepository();
    const result = await repo.findBookingOrderById("00000000-0000-0000-0000-000000000000");

    expect(result).toBeNull();
    expect(fromMock).toHaveBeenCalledWith("booking_orders");
    expect(builder.eq).toHaveBeenCalledWith("id", "00000000-0000-0000-0000-000000000000");
  });

  it("still surfaces a genuine database/server error for a validly-shaped id — never disguised as not-found", async () => {
    const builder = makeBuilder({ data: null, error: { message: "connection terminated unexpectedly" } });
    fromMock.mockImplementation((table: string) => {
      if (table === "booking_orders") return builder;
      throw new Error(`unexpected table ${table}`);
    });

    const repo = createSupabaseBookingRepository();
    await expect(repo.findBookingOrderById("00000000-0000-0000-0000-000000000000")).rejects.toThrow(/connection terminated unexpectedly/);
  });
});

describe("createSupabaseBookingRepository payment safety", () => {
  const row = {
    id: "a1", booking_order_id: "b1", mode: "payment", stripe_checkout_session_id: null, stripe_customer_id: "cus_1",
    amount: "600.00", currency: "usd", status: "created", created_at: "2026-12-20T18:00:00Z",
    checkout_idempotency_key: "key", checkout_request_params: { expires_at: 123 },
  };
  const input = {
    bookingOrderId: "b1", mode: "payment" as const, stripeCustomerId: "cus_1", amount: 600, paymentMethodType: "card" as const,
    packageSubtotalBeforeAchIncentive: null, achSavingsAmount: null, reservation: { idempotencyKey: "key", params: { expires_at: 123 } },
  };
  function builder(result: QueryResult) {
    const b = makeBuilder(result);
    for (const m of ["insert", "update", "is", "neq", "in", "not", "order", "limit"]) b[m] = vi.fn(() => b);
    b.single = vi.fn(() => Promise.resolve(result));
    b.then = (resolve: (v: QueryResult) => void) => resolve(result);
    fromMock.mockReturnValue(b);
    return b;
  }

  it("persists and reads back the reservation", async () => {
    const b = builder({ data: row, error: null });
    const result = await createSupabaseBookingRepository().reservePaymentAttempt(input);
    expect(b.insert).toHaveBeenCalledWith(expect.objectContaining({ checkout_idempotency_key: "key", checkout_request_params: { expires_at: 123 } }));
    expect(result).toMatchObject({ reserved: true, attempt: { createdAt: row.created_at, reservation: input.reservation, review: null } });
  });

  it("maps guard rejections and rethrows other errors", async () => {
    const repo = createSupabaseBookingRepository();
    builder({ data: null, error: { message: "CHECKOUT_ATTEMPT_ACTIVE" } });
    expect(await repo.reservePaymentAttempt(input)).toEqual({ reserved: false, reason: "active_attempt" });
    builder({ data: null, error: { message: "PAYMENT_REVIEW_REQUIRED" } });
    expect(await repo.reservePaymentAttempt(input)).toEqual({ reserved: false, reason: "review_required" });
    builder({ data: null, error: { message: "timeout" } });
    await expect(repo.reservePaymentAttempt(input)).rejects.toThrow("timeout");
  });

  it("lists only unresolved reviews and calls the resolution function", async () => {
    const repo = createSupabaseBookingRepository();
    const b = builder({ data: [], error: null });
    await repo.listPaymentReviewsForQuote("q1");
    expect(b.is).toHaveBeenCalledWith("review_resolved_at", null);
    rpcMock.mockResolvedValueOnce({ data: "r1", error: null });
    expect(await repo.resolvePaymentAttemptReview({
      paymentAttemptId: "a1", resolutionType: "payment_refunded", reason: "why", resolvedByAdminUserId: "u1", stripePaymentIntentId: "pi_1", stripeRefundId: "re_1",
      stripeSetupIntentId: null, stripeStatus: "succeeded", verifiedAmount: 500, verifiedSubtotal: null, verifiedTax: null, verifiedCurrency: "usd",
    })).toBe("r1");
    expect(rpcMock).toHaveBeenCalledWith("resolve_payment_attempt_review", expect.objectContaining({ p_payment_attempt_id: "a1", p_stripe_refund_id: "re_1", p_verified_amount: 500 }));
    builder({ data: { id: "r1", payment_attempt_id: "a1", resolution_type: "payment_refunded", stripe_status: "succeeded", verified_amount: "500.00" }, error: null });
    expect(await repo.findPaymentReviewResolution("a1")).toMatchObject({ id: "r1", verifiedAmount: 500, verifiedTax: null, stripeStatus: "succeeded" });
  });

  it("finds the verified PaymentIntent in the ledger for later package refunds", async () => {
    builder({ data: { ...row, status: "completed", review_required_at: "t1", review_resolved_at: "t2", stripe_payment_intent_id: null }, error: null });
    const attempt = fromMock();
    builder({ data: { stripe_payment_intent_id: "pi_ledger" }, error: null });
    fromMock.mockReturnValueOnce(attempt);
    expect(await createSupabaseBookingRepository().findCompletedPaymentAttemptForBookingOrder("b1")).toMatchObject({ stripePaymentIntentId: "pi_ledger", review: { resolvedAt: "t2" } });
  });

  it("reads review evidence and never overwrites a held attempt", async () => {
    const repo = createSupabaseBookingRepository();
    const b = builder({ data: { ...row, status: "processing", review_required_at: "t1", review_reason_code: "amount_mismatch", received_amount: "500.00", received_at: "t0" }, error: null });
    expect((await repo.findPaymentAttemptBySessionId("cs_1"))?.review).toMatchObject({ reasonCode: "amount_mismatch", receivedAmount: 500, receivedTax: null });
    await repo.updatePaymentAttemptBySessionId("cs_1", { status: "failed" });
    expect(b.is).toHaveBeenCalledWith("review_required_at", null);
    expect(b.in).toHaveBeenCalledWith("status", ["created", "processing"]);
  });
});
