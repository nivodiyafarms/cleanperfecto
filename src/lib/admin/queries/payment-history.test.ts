import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PaymentHistory } from "@/components/admin/PaymentHistory";
import {
  buildAdminPaymentHistoryView,
  resolveAmountToCollect,
} from "@/lib/admin/financial-visibility";

describe("PaymentHistory component rendering", () => {
  it("renders Date unavailable when no trustworthy timestamp exists", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentHistory, {
        entries: [
          {
            paymentMethod: "Zelle",
            paymentStatus: "Failed",
            paymentDate: null,
            serviceAmount: 120,
            taxAmount: null,
            tipAmount: null,
            amountRefunded: 0,
            netReceived: 0,
            isCurrentAttempt: false,
          },
        ],
        visitOutstandingBalance: 120,
        amountToCollect: { kind: "amount", amount: 120, label: "$120" },
        defaultOpen: true,
      })
    );
    expect(html).toContain("Date unavailable");
    expect(html).not.toMatch(/1969|1970/);
  });

  it("shows outstanding balance and amount to collect once, not per historical attempt", () => {
    const view = buildAdminPaymentHistoryView({
      currentPayment: {
        paymentMethodType: "stripe_card",
        status: "created",
        paidAt: null,
        createdAt: new Date("2026-12-28T18:00:00Z"),
        approvedAmount: 120,
        taxAmount: null,
        tipAmount: null,
        totalAmount: null,
        refundedAmount: 0,
      },
      priorAttempts: [
        {
          paymentMethodType: "zelle",
          status: "failed",
          paidAt: null,
          createdAt: null,
          approvedAmount: 120,
          taxAmount: null,
          tipAmount: null,
          totalAmount: null,
          refundedAmount: 0,
        },
      ],
      isPrepaidPackage: false,
      visitPaymentStatus: "awaiting_payment",
      amountDueFromCustomer: 120,
    });

    const html = renderToStaticMarkup(
      createElement(PaymentHistory, {
        entries: view.entries,
        visitOutstandingBalance: view.visitOutstandingBalance,
        amountToCollect: view.amountToCollect,
        defaultOpen: true,
      })
    );

    // Outstanding / amount to collect appear once (visit-level footer), not inside each attempt
    const outstandingMatches = html.match(/Outstanding balance/g) ?? [];
    const collectMatches = html.match(/Amount to collect/g) ?? [];
    expect(outstandingMatches).toHaveLength(1);
    expect(collectMatches).toHaveLength(1);
    expect(html).toContain("Earlier payment attempt");
    expect(html).toContain("Payment details");
  });

  it("shows Payment processing instead of a dollar collection amount", () => {
    const amountToCollect = resolveAmountToCollect({
      isPrepaidPackage: false,
      paymentStatus: "processing",
      amountDueFromCustomer: 120,
    });
    const html = renderToStaticMarkup(
      createElement(PaymentHistory, {
        entries: [],
        visitOutstandingBalance: 0,
        amountToCollect,
        defaultOpen: true,
      })
    );
    expect(html).toContain("Payment processing");
  });

  it("is collapsed by default (details open attribute absent)", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentHistory, {
        entries: [],
        visitOutstandingBalance: 0,
        amountToCollect: { kind: "zero", amount: 0, label: "$0.00" },
      })
    );
    expect(html).toContain("Payment History");
    expect(html).not.toMatch(/<details[^>]*\sopen[\s>]/);
  });
});

describe("Visit page Payment History uniqueness", () => {
  it("renders exactly one PaymentHistory section on the visit detail page", () => {
    const source = readFileSync(
      join(process.cwd(), "src/app/admin/(protected)/visits/[visitId]/page.tsx"),
      "utf8"
    );
    const openings = source.match(/<PaymentHistory[\s>]/g) ?? [];
    expect(openings).toHaveLength(1);
    // Must sit below BookingSummary
    const summaryIdx = source.indexOf("<BookingSummary");
    const historyIdx = source.indexOf("<PaymentHistory");
    expect(summaryIdx).toBeGreaterThan(-1);
    expect(historyIdx).toBeGreaterThan(summaryIdx);
  });
});
