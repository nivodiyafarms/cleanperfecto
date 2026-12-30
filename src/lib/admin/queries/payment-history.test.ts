import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminServiceVisitDetail } from "@/lib/admin/queries/service-visits";
import type { BookingOrderRow } from "@/lib/booking/types";
import type {
  PrepaidPackageRow,
  ServiceVisitPaymentRow,
  ServiceVisitPricingRow,
} from "@/lib/scheduling/domain-types";
import {
  resolveAmountToCollect,
  type AmountToCollectDisplay,
  type ResolveAmountToCollectInput,
} from "@/lib/admin/financial-visibility";

const db = vi.hoisted(() => ({
  visit: null as unknown,
  booking: null as unknown,
  pricing: null as unknown,
  payment: null as unknown,
  pkg: null as unknown,
  scopeAmount: null as number | null,
  audit: [] as unknown[],
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    from(table: string) {
      const rows =
        table === "customers"
          ? [{ id: "cust-1", name: "Test Customer", email: null, phone: null }]
          : table === "financial_audit_log"
            ? db.audit
            : [];
      const query = {
        select: () => query,
        eq: () => query,
        order: async () => ({ data: rows, error: null }),
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      };
      return query;
    },
  }),
}));

vi.mock("@/lib/scheduling/supabase-scheduling-repository", () => ({
  createSupabaseSchedulingRepository: () => ({
    listServiceVisitNotifications: async () => [],
    listRecurringVisitPlans: async () => [],
    listTaxReversalReconciliationsForTarget: async () => [],
    findServiceVisitById: async () => null,
    findServiceVisitPricingByVisitId: async () => db.pricing,
    findServiceVisitPaymentByVisitId: async () => db.payment,
    findPrepaidPackageById: async () => db.pkg,
    findRecurringScheduleById: async () => ({ id: "sched-1", cadence: "biweekly" }),
    findActiveRecurringScopeVersion: async () =>
      db.scopeAmount == null ? null : { approvedBaseAmount: db.scopeAmount },
  }),
}));
vi.mock("@/lib/booking/supabase-booking-repository", () => ({
  createSupabaseBookingRepository: () => ({ findBookingOrderById: async () => db.booking }),
}));
vi.mock("@/lib/admin/queries/service-visits", () => ({
  findServiceVisitDetail: async () => db.visit,
  listServiceFeeAssessments: async () => [],
  listServiceVisitEvents: async () => [],
}));
vi.mock("@/lib/admin/queries/cleaners", () => ({ listCleaners: async () => [] }));
vi.mock("@/lib/admin/queries/visit-scope", () => ({ resolveDurationInputForVisit: async () => null }));
vi.mock("@/lib/admin/card-on-file", () => ({ customerHasCardOnFile: async () => false }));
vi.mock("@/lib/admin/require-admin", () => ({ requireAdmin: async () => ({ role: "owner_admin" }) }));
vi.mock("@/lib/consent/consent-repository", () => ({
  createSupabaseConsentRepository: () => ({ findActiveVersion: async () => null }),
}));
vi.mock("@/lib/payments/visit-qr-code", () => ({ buildVisitPaymentQrCode: async () => null }));
vi.mock("@/lib/payments/visit-payment-gateway", () => ({ createStripeVisitPaymentGateway: () => ({}) }));
vi.mock("@/components/admin/ActionForm", () => ({ default: () => null }));
vi.mock("@/components/admin/RecordCashZellePaymentForm", () => ({ default: () => null }));

import AdminVisitDetailPage from "@/app/admin/(protected)/visits/[visitId]/page";
import { BookingSummary } from "@/components/admin/BookingSummary";
import { PaymentHistory } from "@/components/admin/PaymentHistory";
import { resolveBookingSummaryForVisit } from "./booking-summary";
import { loadAdminPaymentHistoryForVisit } from "./payment-history";

type Visit = AdminServiceVisitDetail;

function visit(overrides: Partial<Visit> = {}): Visit {
  return {
    id: "visit-1",
    status: "completed",
    cleaningType: "standard",
    frequency: "one_time",
    visitNumber: null,
    requestedStartAt: "2026-12-28T16:00:00Z",
    confirmedStartAt: "2026-12-28T16:00:00Z",
    confirmedEndAt: "2026-12-28T18:00:00Z",
    estimatedServiceMinutes: 120,
    prepaidPackageId: null,
    bookingOrderId: "booking-1",
    recurringScheduleId: null,
    customerId: "cust-1",
    customerName: "Test Customer",
    serviceCity: "Frisco",
    serviceState: "TX",
    serviceZip: "75056",
    assignedCleaners: [],
    timezone: "America/Chicago",
    estimatedLaborMinutes: 120,
    recommendedCleanerCount: 1,
    turnaroundBufferMinutes: 0,
    serviceAddressLine1: "1 Test St",
    serviceAddressLine2: null,
    quoteRequestId: null,
    reviewRequestSuppressed: false,
    ...overrides,
  };
}

function booking(total: number): BookingOrderRow {
  return {
    id: "booking-1",
    quoteRequestId: null,
    bookingType: "normal",
    cleaningType: "standard",
    frequency: "one_time",
    calculatedTotal: total,
    displayRangeLower: null,
    displayRangeUpper: null,
    pricingSnapshot: null,
    visitCount: 1,
  } as unknown as BookingOrderRow;
}

function pricing(due: number, overrides: Partial<ServiceVisitPricingRow> = {}): ServiceVisitPricingRow {
  return {
    id: "pricing-1",
    serviceVisitId: "visit-1",
    pricingVersion: "test",
    pricingSnapshot: {},
    baseAmount: due,
    addOnIds: [],
    addOnAmount: 0,
    customAdjustments: [],
    customChargeAmount: 0,
    customDiscountAmount: 0,
    totalAmount: due,
    amountDueFromCustomer: due,
    priceStatus: "confirmed",
    paymentStatus: "awaiting_payment",
    requiresCustomerApproval: false,
    previouslyApprovedAmount: due,
    confirmedAt: new Date("2026-12-28T18:00:00Z"),
    confirmedBy: "admin:1",
    revisionNumber: 0,
    ...overrides,
  };
}

function payment(amount: number, overrides: Partial<ServiceVisitPaymentRow> = {}): ServiceVisitPaymentRow {
  return {
    id: "pay-1",
    serviceVisitId: "visit-1",
    serviceVisitPricingId: "pricing-1",
    approvedAmount: amount,
    referralCreditAmount: 0,
    tipAmount: null,
    taxAmount: null,
    totalAmount: null,
    tipSelectionType: null,
    tipSelectedAt: null,
    tipConfirmedAt: null,
    paymentMethodType: "stripe_card",
    status: "created",
    refundedAmount: 0,
    paidAt: null,
    createdAt: new Date("2026-12-28T18:05:00Z"),
    ...overrides,
  } as ServiceVisitPaymentRow;
}

function pkg(overrides: Partial<PrepaidPackageRow> = {}): PrepaidPackageRow {
  return {
    id: "pkg-1",
    customerId: "cust-1",
    bookingOrderId: "booking-1",
    frequency: "biweekly",
    purchasedVisitCount: 6,
    remainingVisitCount: 4,
    packageTotalPaid: 900,
    effectivePricePerVisit: 150,
    status: "active",
    purchasedAt: new Date("2026-11-01T00:00:00Z"),
    ...overrides,
  };
}

const prepaidVisit = visit({ prepaidPackageId: "pkg-1", bookingOrderId: null, frequency: null, visitNumber: 3 });
const recurringVisit = visit({ recurringScheduleId: "sched-1", bookingOrderId: null, frequency: null, visitNumber: 3 });

/** Flattened "label|value" text of rendered markup. */
function text(html: string): string {
  return html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

async function renderPage(): Promise<string> {
  return renderToStaticMarkup(
    await AdminVisitDetailPage({ params: Promise.resolve({ visitId: "visit-1" }), searchParams: Promise.resolve({}) })
  );
}

interface Scenario {
  name: string;
  visit: Visit;
  booked?: number;
  pricing?: ServiceVisitPricingRow;
  payment?: ServiceVisitPaymentRow;
  pkg?: PrepaidPackageRow;
  scope?: number;
  expected: AmountToCollectDisplay;
  context?: string;
}

const settled: AmountToCollectDisplay = { kind: "settled", amount: 0, label: "$0.00" };
const covered: AmountToCollectDisplay = { kind: "prepaid_covered", amount: 0, label: "$0.00" };
const notFinalized: AmountToCollectDisplay = { kind: "not_finalized", amount: null, label: "Not finalized" };
const unverified: AmountToCollectDisplay = { kind: "unavailable", amount: null, label: "Coverage unverified" };
const selected = new Date("2026-12-28T18:10:00Z");

const scenarios: Scenario[] = [
  ...(["paid", "partially_refunded", "refunded"] as const).map((status) => ({
    name: `${status} → $0.00`,
    visit: recurringVisit,
    scope: 120,
    pricing: pricing(120, { paymentStatus: status }),
    payment: payment(120, {
      status,
      taxAmount: 9.9,
      tipAmount: 0,
      totalAmount: 129.9,
      refundedAmount: status === "paid" ? 0 : status === "refunded" ? 129.9 : 20,
      paidAt: selected,
    }),
    expected: settled,
  })),
  {
    name: "no payment due → $0.00",
    visit: visit(),
    booked: 15,
    pricing: pricing(15, { paymentStatus: "no_payment_due" }),
    payment: payment(15, { status: "no_payment_due", referralCreditAmount: 15, taxAmount: 0, totalAmount: 0 }),
    expected: settled,
  },
  { name: "verified prepaid without charges → $0.00", visit: prepaidVisit, pkg: pkg(), expected: covered },
  {
    name: "prepaid $30 extras, tax unknown → before tax",
    visit: prepaidVisit,
    pkg: pkg(),
    pricing: pricing(30, { baseAmount: 0, addOnAmount: 30 }),
    expected: { kind: "before_tax", amount: 30, label: "$30.00 before tax" },
  },
  {
    name: "LJAMARRO $435 booked, no pricing or payment → Not finalized",
    visit: visit({ status: "work_finished" }),
    booked: 435,
    expected: notFinalized,
    context: "Booked price|$435.00",
  },
  {
    name: "$170 recurring, no pricing → Not finalized",
    visit: recurringVisit,
    scope: 170,
    expected: notFinalized,
    context: "Scheduled price|$170.00",
  },
  {
    name: "generated recurring visit without approved scope → Price unavailable",
    visit: recurringVisit,
    expected: { kind: "unavailable", amount: null, label: "Price unavailable" },
  },
  {
    name: "processing → Payment processing",
    visit: visit(),
    booked: 120,
    pricing: pricing(120, { paymentStatus: "processing" }),
    payment: payment(120, { status: "processing", taxAmount: 9.9, tipAmount: 0, totalAmount: 129.9 }),
    expected: { kind: "processing", amount: null, label: "Payment processing" },
  },
  { name: "cancelled prepaid package → Coverage unverified", visit: prepaidVisit, pkg: pkg({ status: "cancelled" }), expected: unverified },
  { name: "unverified prepaid package → Coverage unverified", visit: prepaidVisit, pkg: pkg({ packageTotalPaid: undefined }), expected: unverified },
  {
    name: "$3 + $0.25 saved tax → $3.25",
    visit: visit(),
    booked: 3,
    pricing: pricing(3),
    payment: payment(3, { taxAmount: 0.25, tipAmount: 0, totalAmount: 3.25, tipSelectedAt: selected }),
    expected: { kind: "payable", amount: 3.25, label: "$3.25" },
  },
  {
    name: "$120 − $20 credit, tax unknown → $100.00 before tax",
    visit: visit(),
    booked: 120,
    pricing: pricing(120),
    payment: payment(120, { referralCreditAmount: 20 }),
    expected: { kind: "before_tax", amount: 100, label: "$100.00 before tax" },
  },
  {
    name: "credit already inside saved total is not subtracted twice",
    visit: visit(),
    booked: 120,
    pricing: pricing(120),
    payment: payment(120, { referralCreditAmount: 20, taxAmount: 8.25, tipAmount: 0, totalAmount: 108.25 }),
    expected: { kind: "payable", amount: 108.25, label: "$108.25" },
  },
];

beforeEach(() => {
  Object.assign(db, { visit: null, booking: null, pricing: null, payment: null, pkg: null, scopeAmount: null, audit: [] });
});

describe("financial display scenarios", () => {
  it.each(scenarios)("$name", async (s) => {
    const input: ResolveAmountToCollectInput = {
      isPrepaidPackage: s.visit.prepaidPackageId != null,
      packagePaidVerified: s.pkg?.status === "active" && (s.pkg.packageTotalPaid ?? 0) > 0,
      pricing: s.pricing ?? null,
      payment: s.payment ?? null,
      referencePrice: s.booked ?? s.scope ?? null,
    };
    expect(resolveAmountToCollect(input)).toEqual(s.expected);

    Object.assign(db, {
      visit: s.visit,
      booking: s.booked != null ? booking(s.booked) : null,
      pricing: s.pricing ?? null,
      payment: s.payment ?? null,
      pkg: s.pkg ?? null,
      scopeAmount: s.scope ?? null,
    });

    const summary = (await resolveBookingSummaryForVisit({ ...s.visit, visitId: s.visit.id }))!;
    const history = await loadAdminPaymentHistoryForVisit(s.visit.id, summary.collectionInput);
    expect(summary.amountToCollect).toEqual(s.expected);
    expect(history.amountToCollect).toEqual(s.expected);

    const summaryText = text(renderToStaticMarkup(createElement(BookingSummary, { data: summary })));
    const collapsedText = text(renderToStaticMarkup(createElement(BookingSummary, { data: summary, expanded: false })));
    const historyText = text(renderToStaticMarkup(createElement(PaymentHistory, { ...history })));
    expect(summaryText).toContain(`|Amount to collect|${s.expected.label}|`);
    expect(collapsedText).toContain(`|Amount to collect|${s.expected.label}|`);
    expect(historyText).toContain(`|Outstanding balance|${s.expected.label}|`);
    expect(count(summaryText, "Amount to collect")).toBe(1);
    expect(count(historyText, "Outstanding balance")).toBe(1);
    if (s.context) expect(summaryText).toContain(s.context);

    const pageText = text(await renderPage());
    expect(pageText).toContain(`|Amount to collect: ${s.expected.label}|`);
    expect(pageText).toContain(`|Outstanding balance|${s.expected.label}|`);
  });
});

describe("saved payment applicability", () => {
  const base = { isPrepaidPackage: false, pricing: pricing(100) };
  const withTip = { taxAmount: 8.25, tipAmount: 20, totalAmount: 128.25, tipSelectedAt: selected };

  it("includes a tip only once confirmed", () => {
    expect(resolveAmountToCollect({ ...base, payment: payment(100, withTip) }).amount).toBe(108.25);
    expect(
      resolveAmountToCollect({ ...base, payment: payment(100, { ...withTip, tipConfirmedAt: selected }) }).amount
    ).toBe(128.25);
  });

  it("ignores saved totals from stale or superseded pricing", () => {
    const stale = payment(90, { taxAmount: 7, tipAmount: 0, totalAmount: 97 });
    expect(resolveAmountToCollect({ ...base, payment: stale }).kind).toBe("before_tax");

    const revised = pricing(100, { revisionNumber: 1, confirmedAt: new Date("2026-12-29T00:00:00Z") });
    const old = payment(100, { ...withTip, referralCreditAmount: 0 });
    expect(resolveAmountToCollect({ ...base, pricing: revised, payment: old }).label).toBe("$100.00 before tax");

    const incoherent = payment(100, { taxAmount: 8.25, tipAmount: 0, totalAmount: 50 });
    expect(resolveAmountToCollect({ ...base, payment: incoherent }).kind).toBe("before_tax");
  });

  it.each(["estimated", "pending_customer_approval", "revision_in_progress"] as const)(
    "%s pricing is not finalized",
    (priceStatus) => {
      expect(resolveAmountToCollect({ ...base, pricing: pricing(100, { priceStatus }) })).toEqual(notFinalized);
    }
  );
});

describe("Payment History rendering", () => {
  it("shows one balance and Date unavailable across historical attempts", async () => {
    Object.assign(db, {
      visit: visit(),
      booking: booking(120),
      pricing: pricing(120),
      payment: payment(120),
      audit: [
        { metadata: { priorPayment: { approvedAmount: 150, status: "payment_failed", paidAt: null, totalAmount: 160 } } },
        { metadata: { priorPayment: { approvedAmount: 140, status: "created", createdAt: "1970-01-01T00:00:00Z" } } },
      ],
    });
    const history = await loadAdminPaymentHistoryForVisit("visit-1");
    const rendered = text(renderToStaticMarkup(createElement(PaymentHistory, { ...history })));
    expect(history.entries.slice(1).map((e) => e.paymentDate)).toEqual([null, null]);
    expect(count(rendered, "Date unavailable")).toBe(2);
    expect(rendered).not.toContain("Dec 31");
    expect(count(rendered, "Outstanding balance")).toBe(1);
    expect(count(rendered, "before tax")).toBe(1);
    expect(rendered).toContain("|Outstanding balance|$120.00 before tax|");
  });

  it.each(["scheduled", "completed"] as const)("visit page (%s) renders one collapsed section below the summary", async (status) => {
    Object.assign(db, { visit: visit({ status }), booking: booking(435) });
    const html = await renderPage();
    expect(count(html, "Payment History")).toBe(1);
    const section = html.match(/<details[^>]*><summary[^>]*>Payment History/);
    expect(section).not.toBeNull();
    expect(section![0]).not.toMatch(/\sopen/);
    expect(html.indexOf("Booking Summary")).toBeLessThan(html.indexOf("Payment History"));
  });
});
