import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.fn();
const recordOutsidePayment = vi.fn();
const findServiceVisitById = vi.fn();
const findBookingOrderById = vi.fn();

vi.mock("@/lib/admin/require-admin", () => ({
  requireAdmin: (...args: unknown[]) => requireAdmin(...args),
}));
vi.mock("@/lib/payments/record-outside-payment", () => ({
  recordOutsidePayment: (...args: unknown[]) => recordOutsidePayment(...args),
}));
vi.mock("@/lib/scheduling/supabase-scheduling-repository", () => ({
  createSupabaseSchedulingRepository: () => ({ findServiceVisitById }),
}));
vi.mock("@/lib/booking/supabase-booking-repository", () => ({
  createSupabaseBookingRepository: () => ({ findBookingOrderById }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { recordOutsidePaymentAction } from "./payment-actions";

function form(data: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(data)) fd.set(k, v);
  return fd;
}

describe("recordOutsidePaymentAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findServiceVisitById.mockResolvedValue({ id: "visit-1", bookingOrderId: "book-1" });
    findBookingOrderById.mockResolvedValue({ calculatedTotal: 435, bookingType: "normal", frequency: "one_time" });
    recordOutsidePayment.mockResolvedValue({ paymentId: "pay-1", alreadyRecorded: false, documentsStatus: "issued" });
  });

  it("allows owner_admin", async () => {
    requireAdmin.mockResolvedValue({ adminUserId: "owner-1", role: "owner_admin", supabaseUserId: "u1" });
    const result = await recordOutsidePaymentAction(null, form({
      serviceVisitId: "visit-1",
      paymentMethodType: "zelle",
      serviceAmount: "435",
      taxAmount: "37",
      tipAmount: "0",
      totalReceived: "472",
      paymentReceivedOn: "2026-10-15",
      confirmCompleted: "true",
      confirmReceived: "true",
    }));
    expect(result.ok).toBe(true);
    expect(recordOutsidePayment).toHaveBeenCalled();
  });

  it("rejects operations admin before calling domain", async () => {
    requireAdmin.mockResolvedValue({ adminUserId: "ops-1", role: "operations", supabaseUserId: "u2" });
    await expect(
      recordOutsidePaymentAction(null, form({
        serviceVisitId: "visit-1",
        paymentMethodType: "zelle",
        serviceAmount: "435",
        taxAmount: "37",
        tipAmount: "0",
        totalReceived: "472",
        paymentReceivedOn: "2026-10-15",
        confirmCompleted: "true",
        confirmReceived: "true",
      }))
    ).rejects.toThrow(/record_outside_payment/);
    expect(recordOutsidePayment).not.toHaveBeenCalled();
  });
});
