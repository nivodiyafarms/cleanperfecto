import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolvePaymentHistoryEntry } from "@/lib/admin/financial-visibility";

describe("Payment History wiring", () => {
  it("visit detail page renders collapsible PaymentHistory", () => {
    const source = readFileSync(
      join(process.cwd(), "src/app/admin/(protected)/visits/[visitId]/page.tsx"),
      "utf8"
    );
    expect(source).toContain('from "@/components/admin/PaymentHistory"');
    expect(source).toContain("loadAdminPaymentHistoryForVisit");
    expect(source).toContain("<PaymentHistory entries={paymentHistoryEntries}");
  });

  it("PaymentHistory component is collapsed by default and admin-only copy", () => {
    const source = readFileSync(join(process.cwd(), "src/components/admin/PaymentHistory.tsx"), "utf8");
    expect(source).toContain("Payment History");
    expect(source).toContain("Outstanding balance");
    expect(source).toContain("Net received");
    expect(source).toContain("Amount refunded");
    expect(source).toContain("defaultOpen = false");
  });

  it("customer portal sources do not import admin PaymentHistory", () => {
    const customerPortal = readFileSync(join(process.cwd(), "src/lib/customer-portal/queries.ts"), "utf8");
    expect(customerPortal).not.toContain("PaymentHistory");
    expect(customerPortal).not.toContain("resolvePaymentHistoryEntry");
  });
});

describe("multi-attempt payment history composition", () => {
  it("lists Stripe then refunded attempt with verified balances", () => {
    const current = resolvePaymentHistoryEntry({
      paymentMethodType: "stripe_card",
      status: "partially_refunded",
      paidAt: new Date("2026-12-28T18:00:00Z"),
      approvedAmount: 435,
      taxAmount: 10,
      tipAmount: 20,
      totalAmount: 465,
      refundedAmount: 50,
    });
    const priorFailed = resolvePaymentHistoryEntry({
      paymentMethodType: "zelle",
      status: "failed",
      paidAt: null,
      createdAt: new Date("2026-12-27T12:00:00Z"),
      approvedAmount: 435,
      taxAmount: null,
      tipAmount: null,
      totalAmount: null,
      refundedAmount: 0,
      amountDueFromCustomer: 435,
    });

    expect(current.netReceived).toBe(415);
    expect(current.outstandingBalance).toBe(0);
    expect(priorFailed.paymentMethod).toBe("Zelle");
    expect(priorFailed.outstandingBalance).toBe(435);
  });
});
