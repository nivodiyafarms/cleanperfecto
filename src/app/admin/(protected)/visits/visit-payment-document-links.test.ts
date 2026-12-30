import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("admin visit Payment document links", () => {
  const source = readFileSync(resolve(__dirname, "[visitId]/page.tsx"), "utf8");

  it("loads documents for every settled visit payment status via resolveVisitPaymentDocuments", () => {
    expect(source).toContain("isSettledVisitPaymentStatus");
    expect(source).toContain("resolveVisitPaymentDocuments");
    expect(source).toContain("serviceVisitId: visitId");
    expect(source).toContain("serviceVisitPaymentId: visitPayment.id");
  });

  it("links invoice and receipt numbers to admin document pages with 44px tap targets", () => {
    expect(source).toContain("`/admin/invoices/${paymentDocuments.invoice.id}`");
    expect(source).toContain("`/admin/receipts/${paymentDocuments.receipt.id}`");
    expect(source).toContain('min-h-[44px]');
    expect(source).toContain("Not issued");
    // Must not gate document links on outsideSettlement alone.
    expect(source).not.toMatch(/outsideSettlement && outsideDocuments/);
    expect(source).not.toMatch(/outsideSettlement && paymentDocuments/);
  });

  it("does not create documents on page load", () => {
    expect(source).not.toMatch(/issueInvoice|issueReceipt|createInvoice|createReceipt/);
  });
});
