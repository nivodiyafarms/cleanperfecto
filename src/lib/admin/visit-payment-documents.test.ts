import { describe, expect, it } from "vitest";
import type { InvoiceRow, ReceiptRow } from "@/lib/scheduling/domain-types";
import {
  isSettledVisitPaymentStatus,
  resolveVisitPaymentDocuments,
  selectVisitInvoiceForPayment,
  selectVisitReceiptForPayment,
} from "./visit-payment-documents";

function invoice(overrides: Partial<InvoiceRow> & Pick<InvoiceRow, "id" | "invoiceNumber">): InvoiceRow {
  return {
    sourceType: "service_visit",
    serviceVisitId: "visit-a",
    prepaidPackageId: null,
    serviceVisitPricingId: null,
    serviceFeeAssessmentId: null,
    customerId: "customer-a",
    customerDisplayName: "Customer A",
    description: "Visit cleaning",
    serviceAddressLine1: null,
    serviceAddressLine2: null,
    serviceCity: null,
    serviceState: null,
    serviceZip: null,
    serviceDate: null,
    cleaningType: "standard",
    issueDate: new Date("2026-12-01T12:00:00.000Z"),
    currency: "usd",
    baseAmount: 100,
    roomAdjustmentsAmount: 0,
    addOnsAmount: 0,
    addOnsDetail: [],
    travelAmount: 0,
    suppliesAmount: 0,
    customChargesAmount: 0,
    customChargesDetail: [],
    discountAmount: 0,
    discountDescription: null,
    discountDetail: [],
    cancellationFeeAmount: 0,
    taxAmount: 0,
    subtotalAmount: 100,
    totalAmount: 100,
    pricingSnapshot: null,
    paymentStatus: "paid",
    voidAt: null,
    voidReason: null,
    createdAt: new Date("2026-12-01T12:00:00.000Z"),
    updatedAt: new Date("2026-12-01T12:00:00.000Z"),
    ...overrides,
  };
}

function receipt(
  overrides: Partial<ReceiptRow> & Pick<ReceiptRow, "id" | "receiptNumber">
): ReceiptRow {
  return {
    invoiceId: "inv-a",
    customerId: "customer-a",
    sourceType: "visit_payment",
    serviceVisitPaymentId: "pay-a",
    serviceFeeAssessmentId: null,
    prepaidPackageId: null,
    paymentTimestamp: new Date("2026-12-01T12:05:00.000Z"),
    amountPaid: 100,
    taxPaid: 0,
    tipPaid: 0,
    paymentMethodDisplay: "Card",
    stripePaymentIntentId: null,
    stripeChargeId: null,
    currency: "usd",
    createdAt: new Date("2026-12-01T12:05:00.000Z"),
    ...overrides,
  };
}

describe("isSettledVisitPaymentStatus", () => {
  it("accepts paid, partially_refunded, and refunded", () => {
    expect(isSettledVisitPaymentStatus("paid")).toBe(true);
    expect(isSettledVisitPaymentStatus("partially_refunded")).toBe(true);
    expect(isSettledVisitPaymentStatus("refunded")).toBe(true);
  });

  it("rejects unsettled and unknown statuses", () => {
    expect(isSettledVisitPaymentStatus("created")).toBe(false);
    expect(isSettledVisitPaymentStatus("failed")).toBe(false);
    expect(isSettledVisitPaymentStatus(null)).toBe(false);
    expect(isSettledVisitPaymentStatus(undefined)).toBe(false);
  });
});

describe("selectVisitInvoiceForPayment", () => {
  it("matches the visit invoice for an outside (manual) settlement", () => {
    const match = invoice({ id: "inv-outside", invoiceNumber: "INV-100" });
    expect(selectVisitInvoiceForPayment([match], "visit-a")?.id).toBe("inv-outside");
  });

  it("matches the visit invoice for a card payment", () => {
    const match = invoice({
      id: "inv-card",
      invoiceNumber: "INV-200",
      serviceVisitId: "visit-card",
    });
    expect(selectVisitInvoiceForPayment([match], "visit-card")?.id).toBe("inv-card");
  });

  it("returns null when no invoice was issued for the visit", () => {
    expect(selectVisitInvoiceForPayment([], "visit-a")).toBeNull();
    expect(
      selectVisitInvoiceForPayment(
        [invoice({ id: "inv-other", invoiceNumber: "INV-9", serviceVisitId: "visit-other" })],
        "visit-a"
      )
    ).toBeNull();
  });

  it("never substitutes a prepaid-package purchase invoice for a visit invoice", () => {
    const prepaid = invoice({
      id: "inv-prepaid",
      invoiceNumber: "INV-P",
      sourceType: "prepaid_package",
      serviceVisitId: null,
      prepaidPackageId: "pkg-1",
    });
    // Even if a bad row somehow carried the visit id, sourceType gates it out.
    const prepaidWithVisitId = invoice({
      id: "inv-bad",
      invoiceNumber: "INV-BAD",
      sourceType: "prepaid_package",
      serviceVisitId: "visit-a",
      prepaidPackageId: "pkg-1",
    });
    expect(selectVisitInvoiceForPayment([prepaid, prepaidWithVisitId], "visit-a")).toBeNull();
  });

  it("prefers the non-void invoice when a voided one also matches the visit", () => {
    const voided = invoice({
      id: "inv-void",
      invoiceNumber: "INV-001",
      paymentStatus: "void",
      issueDate: new Date("2026-12-02T10:00:00.000Z"),
      createdAt: new Date("2026-12-02T10:00:00.000Z"),
    });
    const active = invoice({
      id: "inv-active",
      invoiceNumber: "INV-002",
      paymentStatus: "paid",
      issueDate: new Date("2026-12-01T10:00:00.000Z"),
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
    });
    expect(selectVisitInvoiceForPayment([voided, active], "visit-a")?.id).toBe("inv-active");
    expect(selectVisitInvoiceForPayment([active, voided], "visit-a")?.id).toBe("inv-active");
  });

  it("picks deterministically among multiple non-void matches (newest issueDate, then createdAt, then invoiceNumber)", () => {
    const older = invoice({
      id: "inv-old",
      invoiceNumber: "INV-010",
      issueDate: new Date("2026-11-01T00:00:00.000Z"),
      createdAt: new Date("2026-11-01T00:00:00.000Z"),
    });
    const newer = invoice({
      id: "inv-new",
      invoiceNumber: "INV-011",
      issueDate: new Date("2026-12-15T00:00:00.000Z"),
      createdAt: new Date("2026-12-15T00:00:00.000Z"),
    });
    expect(selectVisitInvoiceForPayment([older, newer], "visit-a")?.id).toBe("inv-new");

    const sameIssueA = invoice({
      id: "inv-a",
      invoiceNumber: "INV-020",
      issueDate: new Date("2026-12-15T00:00:00.000Z"),
      createdAt: new Date("2026-12-15T01:00:00.000Z"),
    });
    const sameIssueB = invoice({
      id: "inv-b",
      invoiceNumber: "INV-021",
      issueDate: new Date("2026-12-15T00:00:00.000Z"),
      createdAt: new Date("2026-12-15T02:00:00.000Z"),
    });
    expect(selectVisitInvoiceForPayment([sameIssueA, sameIssueB], "visit-a")?.id).toBe("inv-b");

    const tieA = invoice({
      id: "inv-tie-a",
      invoiceNumber: "INV-030",
      issueDate: new Date("2026-12-15T00:00:00.000Z"),
      createdAt: new Date("2026-12-15T02:00:00.000Z"),
    });
    const tieB = invoice({
      id: "inv-tie-b",
      invoiceNumber: "INV-031",
      issueDate: new Date("2026-12-15T00:00:00.000Z"),
      createdAt: new Date("2026-12-15T02:00:00.000Z"),
    });
    expect(selectVisitInvoiceForPayment([tieA, tieB], "visit-a")?.invoiceNumber).toBe("INV-031");
  });

  it("isolates across customers/visits — never returns another visit's invoice", () => {
    const otherCustomer = invoice({
      id: "inv-other-customer",
      invoiceNumber: "INV-X",
      customerId: "customer-b",
      serviceVisitId: "visit-b",
    });
    expect(selectVisitInvoiceForPayment([otherCustomer], "visit-a")).toBeNull();
  });
});

describe("selectVisitReceiptForPayment", () => {
  it("matches receipt by serviceVisitPaymentId for outside and card payments", () => {
    const outside = receipt({
      id: "rcpt-outside",
      receiptNumber: "RCP-100",
      serviceVisitPaymentId: "pay-outside",
      paymentMethodDisplay: "Cash (outside)",
    });
    const card = receipt({
      id: "rcpt-card",
      receiptNumber: "RCP-200",
      serviceVisitPaymentId: "pay-card",
      paymentMethodDisplay: "Visa •••• 4242",
    });
    expect(selectVisitReceiptForPayment([outside, card], "pay-outside")?.id).toBe("rcpt-outside");
    expect(selectVisitReceiptForPayment([outside, card], "pay-card")?.id).toBe("rcpt-card");
  });

  it("returns null when no receipt was issued for the payment", () => {
    expect(selectVisitReceiptForPayment([], "pay-a")).toBeNull();
    expect(
      selectVisitReceiptForPayment(
        [receipt({ id: "rcpt-other", receiptNumber: "RCP-9", serviceVisitPaymentId: "pay-other" })],
        "pay-a"
      )
    ).toBeNull();
  });

  it("never substitutes prepaid-package or fee receipts for a visit payment receipt", () => {
    const prepaid = receipt({
      id: "rcpt-prepaid",
      receiptNumber: "RCP-P",
      sourceType: "prepaid_package",
      serviceVisitPaymentId: null,
      prepaidPackageId: "pkg-1",
    });
    const fee = receipt({
      id: "rcpt-fee",
      receiptNumber: "RCP-F",
      sourceType: "cancellation_fee",
      serviceVisitPaymentId: null,
      serviceFeeAssessmentId: "fee-1",
    });
    const prepaidWithPaymentId = receipt({
      id: "rcpt-bad",
      receiptNumber: "RCP-BAD",
      sourceType: "prepaid_package",
      serviceVisitPaymentId: "pay-a",
      prepaidPackageId: "pkg-1",
    });
    expect(
      selectVisitReceiptForPayment([prepaid, fee, prepaidWithPaymentId], "pay-a")
    ).toBeNull();
  });

  it("still matches a refunded visit payment's receipt by payment id", () => {
    const refundedPaymentReceipt = receipt({
      id: "rcpt-refunded",
      receiptNumber: "RCP-R",
      serviceVisitPaymentId: "pay-refunded",
      amountPaid: 200,
    });
    expect(selectVisitReceiptForPayment([refundedPaymentReceipt], "pay-refunded")?.id).toBe(
      "rcpt-refunded"
    );
  });

  it("isolates across payments — never returns another payment's receipt", () => {
    const other = receipt({
      id: "rcpt-other",
      receiptNumber: "RCP-O",
      customerId: "customer-b",
      serviceVisitPaymentId: "pay-b",
    });
    expect(selectVisitReceiptForPayment([other], "pay-a")).toBeNull();
  });
});

describe("resolveVisitPaymentDocuments", () => {
  it("resolves invoice + receipt together for a settled visit payment", () => {
    const docs = resolveVisitPaymentDocuments({
      serviceVisitId: "visit-a",
      serviceVisitPaymentId: "pay-a",
      invoices: [
        invoice({ id: "inv-a", invoiceNumber: "INV-1" }),
        invoice({
          id: "inv-prepaid",
          invoiceNumber: "INV-P",
          sourceType: "prepaid_package",
          serviceVisitId: null,
          prepaidPackageId: "pkg-1",
        }),
      ],
      receipts: [
        receipt({ id: "rcpt-a", receiptNumber: "RCP-1" }),
        receipt({
          id: "rcpt-prepaid",
          receiptNumber: "RCP-P",
          sourceType: "prepaid_package",
          serviceVisitPaymentId: null,
          prepaidPackageId: "pkg-1",
        }),
      ],
    });
    expect(docs.invoice?.id).toBe("inv-a");
    expect(docs.receipt?.id).toBe("rcpt-a");
  });

  it("reports missing documents as null (UI shows Not issued — never invents docs)", () => {
    const docs = resolveVisitPaymentDocuments({
      serviceVisitId: "visit-a",
      serviceVisitPaymentId: "pay-a",
      invoices: [],
      receipts: [],
    });
    expect(docs).toEqual({ invoice: null, receipt: null });
  });
});
