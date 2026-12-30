import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordOutsidePayment } from "./record-outside-payment";
import { createFakeSchedulingRepository } from "@/lib/scheduling/test-support/fake-scheduling-repository";
import type { ServiceVisitRow } from "@/lib/scheduling/domain-types";
import { InvalidVisitStateError } from "@/lib/scheduling/errors";

vi.mock("@/lib/invoicing/issue-documents-for-visit-payment", () => ({
  issueDocumentsForVisitPayment: vi.fn(async () => ({ invoice: {}, receipt: {} })),
}));

const OWNER_ID = "owner-1";
const OPS_ID = "ops-1";
const BOOKING_ID = "book-1";
const VISIT_ID = "visit-1";

function baseVisit(overrides: Partial<ServiceVisitRow> = {}): ServiceVisitRow {
  return {
    id: VISIT_ID,
    customerId: "cust-1",
    quoteRequestId: null,
    bookingOrderId: BOOKING_ID,
    prepaidPackageId: null,
    recurringScheduleId: null,
    visitNumber: null,
    cleaningType: "standard",
    frequency: "one_time",
    status: "scheduled",
    requestedStartAt: null,
    confirmedAt: new Date(),
    confirmedStartAt: new Date(),
    confirmedEndAt: new Date(),
    estimatedLaborMinutes: 120,
    estimatedServiceMinutes: 120,
    recommendedCleanerCount: 1,
    turnaroundBufferMinutes: 30,
    timezone: "America/Chicago",
    workFinishedAt: null,
    completedAt: null,
    cancelledAt: null,
    serviceAddressLine1: "1 Main",
    serviceAddressLine2: null,
    serviceCity: "Frisco",
    serviceState: "TX",
    serviceAddressIdentity: null,
    reviewRequestSuppressed: false,
    ...overrides,
  };
}

function makeRepo(visitOverrides: Partial<ServiceVisitRow> = {}) {
  return createFakeSchedulingRepository({
    serviceVisits: [baseVisit(visitOverrides)],
    adminUsers: [
      { id: OWNER_ID, role: "owner_admin" },
      { id: OPS_ID, role: "operations" },
    ],
    bookingOrders: [{ id: BOOKING_ID, calculatedTotal: 435, bookingType: "normal", frequency: "one_time" }],
  });
}

type FakeBundle = ReturnType<typeof makeRepo>;

const booking = { calculatedTotal: 435, bookingType: "normal", frequency: "one_time" };

describe("recordOutsidePayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("$435 + $37 + $0 tip => $472 paid, $0 outstanding", async () => {
    const { repo } = makeRepo();
    const result = await recordOutsidePayment(repo, {
      serviceVisitId: VISIT_ID,
      paymentMethodType: "zelle",
      serviceAmount: 435,
      taxAmount: 37,
      tipAmount: 0,
      totalReceived: 472,
      paymentReceivedOn: "2026-10-15",
      externalPaymentReference: "ZL-LJAMARRO",
      privateNote: "acceptance example shape",
      taxManualReason: null,
      confirmCompleted: true,
      confirmReceived: true,
      actorAdminUserId: OWNER_ID,
      actorRole: "owner_admin",
      isOwner: true,
      booking,
    });

    const payment = await repo.findServiceVisitPaymentByVisitId(VISIT_ID);
    const visit = await repo.findServiceVisitById(VISIT_ID);
    expect(result.paymentId).toBe(payment!.id);
    expect(payment!.status).toBe("paid");
    expect(payment!.approvedAmount).toBe(435);
    expect(payment!.taxAmount).toBe(37);
    expect(payment!.tipAmount).toBe(0);
    expect(payment!.totalAmount).toBe(472);
    expect(payment!.taxSource).toBe("manual");
    expect(payment!.taxTransactionStatus).toBe("not_applicable");
    expect(payment!.paymentReceivedOn).toBe("2026-10-15");
    expect(visit!.status).toBe("completed");
    expect(visit!.reviewRequestSuppressed).toBe(true);
    const pricing = await repo.findServiceVisitPricingByVisitId(VISIT_ID);
    expect(pricing!.paymentStatus).toBe("paid");
  });

  it("creates confirmed pricing from verified $435 booking when missing", async () => {
    const { repo } = makeRepo();
    await recordOutsidePayment(repo, {
      serviceVisitId: VISIT_ID,
      paymentMethodType: "cash",
      serviceAmount: 435,
      taxAmount: 37,
      tipAmount: 0,
      totalReceived: 472,
      paymentReceivedOn: "2026-10-15",
      externalPaymentReference: null,
      privateNote: null,
      taxManualReason: null,
      confirmCompleted: true,
      confirmReceived: true,
      actorAdminUserId: OWNER_ID,
      actorRole: "owner_admin",
      isOwner: true,
      booking,
    });
    const pricing = await repo.findServiceVisitPricingByVisitId(VISIT_ID);
    expect(pricing!.priceStatus).toBe("confirmed");
    expect(pricing!.amountDueFromCustomer).toBe(435);
  });

  it("already completed unpaid visit records once; double tap is idempotent", async () => {
    const { repo } = makeRepo({ status: "completed", completedAt: new Date(), workFinishedAt: new Date() });
    await repo.upsertServiceVisitPricing({
      serviceVisitId: VISIT_ID,
      pricingVersion: "v1",
      pricingSnapshot: {},
      baseAmount: 435,
      addOnIds: [],
      addOnAmount: 0,
      totalAmount: 435,
      amountDueFromCustomer: 435,
      priceStatus: "confirmed",
      requiresCustomerApproval: false,
      previouslyApprovedAmount: 435,
    });

    const first = await recordOutsidePayment(repo, {
      serviceVisitId: VISIT_ID,
      paymentMethodType: "zelle",
      serviceAmount: 435,
      taxAmount: 37,
      tipAmount: 0,
      totalReceived: 472,
      paymentReceivedOn: "2026-10-15",
      externalPaymentReference: null,
      privateNote: null,
      taxManualReason: null,
      confirmCompleted: false,
      confirmReceived: true,
      actorAdminUserId: OWNER_ID,
      actorRole: "owner_admin",
      isOwner: true,
      booking,
    });
    const second = await recordOutsidePayment(repo, {
      serviceVisitId: VISIT_ID,
      paymentMethodType: "zelle",
      serviceAmount: 435,
      taxAmount: 37,
      tipAmount: 0,
      totalReceived: 472,
      paymentReceivedOn: "2026-10-15",
      externalPaymentReference: null,
      privateNote: null,
      taxManualReason: null,
      confirmCompleted: false,
      confirmReceived: true,
      actorAdminUserId: OWNER_ID,
      actorRole: "owner_admin",
      isOwner: true,
      booking,
    });
    expect(first.alreadyRecorded).toBe(false);
    expect(second.alreadyRecorded).toBe(true);
    expect(second.paymentId).toBe(first.paymentId);
  });

  it("$435+$37+$20 tip => $492; cash method; backdated date kept", async () => {
    const { repo } = makeRepo();
    await recordOutsidePayment(repo, {
      serviceVisitId: VISIT_ID,
      paymentMethodType: "cash",
      serviceAmount: 435,
      taxAmount: 37,
      tipAmount: 20,
      totalReceived: 492,
      paymentReceivedOn: "2026-09-01",
      externalPaymentReference: null,
      privateNote: null,
      taxManualReason: null,
      confirmCompleted: true,
      confirmReceived: true,
      actorAdminUserId: OWNER_ID,
      actorRole: "owner_admin",
      isOwner: true,
      booking,
    });
    const payment = await repo.findServiceVisitPaymentByVisitId(VISIT_ID);
    expect(payment!.totalAmount).toBe(492);
    expect(payment!.paymentMethodType).toBe("cash");
    expect(payment!.paymentReceivedOn).toBe("2026-09-01");
    expect(payment!.paidAt).toBeInstanceOf(Date);
  });

  it("rejects wrong total / negative / future date / operations admin", async () => {
    const { repo } = makeRepo();
    await expect(
      recordOutsidePayment(repo, {
        serviceVisitId: VISIT_ID,
        paymentMethodType: "zelle",
        serviceAmount: 435,
        taxAmount: 37,
        tipAmount: 0,
        totalReceived: 471,
        paymentReceivedOn: "2026-10-15",
        externalPaymentReference: null,
        privateNote: null,
        taxManualReason: null,
        confirmCompleted: true,
        confirmReceived: true,
        actorAdminUserId: OWNER_ID,
        actorRole: "owner_admin",
        isOwner: true,
        booking,
      })
    ).rejects.toBeInstanceOf(InvalidVisitStateError);

    await expect(
      recordOutsidePayment(repo, {
        serviceVisitId: VISIT_ID,
        paymentMethodType: "zelle",
        serviceAmount: 435,
        taxAmount: -1,
        tipAmount: 0,
        totalReceived: 434,
        paymentReceivedOn: "2026-10-15",
        externalPaymentReference: null,
        privateNote: null,
        taxManualReason: null,
        confirmCompleted: true,
        confirmReceived: true,
        actorAdminUserId: OWNER_ID,
        actorRole: "owner_admin",
        isOwner: true,
        booking,
      })
    ).rejects.toBeInstanceOf(InvalidVisitStateError);

    await expect(
      recordOutsidePayment(repo, {
        serviceVisitId: VISIT_ID,
        paymentMethodType: "zelle",
        serviceAmount: 435,
        taxAmount: 37,
        tipAmount: 0,
        totalReceived: 472,
        paymentReceivedOn: "2099-01-01",
        externalPaymentReference: null,
        privateNote: null,
        taxManualReason: null,
        confirmCompleted: true,
        confirmReceived: true,
        actorAdminUserId: OWNER_ID,
        actorRole: "owner_admin",
        isOwner: true,
        booking,
      })
    ).rejects.toBeInstanceOf(InvalidVisitStateError);

    await expect(
      recordOutsidePayment(repo, {
        serviceVisitId: VISIT_ID,
        paymentMethodType: "zelle",
        serviceAmount: 435,
        taxAmount: 37,
        tipAmount: 0,
        totalReceived: 472,
        paymentReceivedOn: "2026-10-15",
        externalPaymentReference: null,
        privateNote: null,
        taxManualReason: null,
        confirmCompleted: true,
        confirmReceived: true,
        actorAdminUserId: OPS_ID,
        actorRole: "operations",
        isOwner: false,
        booking,
      })
    ).rejects.toBeInstanceOf(InvalidVisitStateError);
  });

  it("rejects active Stripe session / processing and prepaid", async () => {
    const { repo } = makeRepo({ status: "completed", completedAt: new Date() });
    await repo.upsertServiceVisitPricing({
      serviceVisitId: VISIT_ID,
      pricingVersion: "v1",
      pricingSnapshot: {},
      baseAmount: 435,
      addOnIds: [],
      addOnAmount: 0,
      totalAmount: 435,
      amountDueFromCustomer: 435,
      priceStatus: "confirmed",
      requiresCustomerApproval: false,
      previouslyApprovedAmount: 435,
    });
    const { record } = await repo.insertServiceVisitPaymentAttempt({
      serviceVisitId: VISIT_ID,
      serviceVisitPricingId: (await repo.findServiceVisitPricingByVisitId(VISIT_ID))!.id,
      approvedAmount: 435,
      idempotencyKey: `visit-payment:${VISIT_ID}:v1`,
    });
    await repo.updateServiceVisitPaymentTip(record.id, {
      tipBasisAmount: 435,
      tipSelectionType: "custom",
      tipPercentage: null,
      tipAmount: 0,
      taxAmount: 37,
      totalAmount: 472,
      stripeTaxCalculationId: "taxcalc_1",
      taxCalculationExpiresAt: new Date(Date.now() + 86400000),
      taxLocationSnapshot: {},
    });
    await repo.setServiceVisitPaymentIntent(record.id, { stripePaymentIntentId: "pi_live", status: "processing" });

    await expect(
      recordOutsidePayment(repo, {
        serviceVisitId: VISIT_ID,
        paymentMethodType: "zelle",
        serviceAmount: 435,
        taxAmount: 37,
        tipAmount: 0,
        totalReceived: 472,
        paymentReceivedOn: "2026-10-15",
        externalPaymentReference: null,
        privateNote: null,
        taxManualReason: null,
        confirmCompleted: false,
        confirmReceived: true,
        actorAdminUserId: OWNER_ID,
        actorRole: "owner_admin",
        isOwner: true,
        booking,
      })
    ).rejects.toBeInstanceOf(InvalidVisitStateError);

    const { repo: prepaidRepo } = makeRepo({ prepaidPackageId: "pkg-1" });
    await expect(
      recordOutsidePayment(prepaidRepo, {
        serviceVisitId: VISIT_ID,
        paymentMethodType: "zelle",
        serviceAmount: 435,
        taxAmount: 37,
        tipAmount: 0,
        totalReceived: 472,
        paymentReceivedOn: "2026-10-15",
        externalPaymentReference: null,
        privateNote: null,
        taxManualReason: null,
        confirmCompleted: true,
        confirmReceived: true,
        actorAdminUserId: OWNER_ID,
        actorRole: "owner_admin",
        isOwner: true,
        booking,
      })
    ).rejects.toBeInstanceOf(InvalidVisitStateError);
  });

  it("forced DB/audit failure rolls back — no payment left behind", async () => {
    const { repo, state }: FakeBundle = makeRepo();
    state.financialAuditControl.simulateFailure = true;
    await expect(
      recordOutsidePayment(repo, {
        serviceVisitId: VISIT_ID,
        paymentMethodType: "zelle",
        serviceAmount: 435,
        taxAmount: 37,
        tipAmount: 0,
        totalReceived: 472,
        paymentReceivedOn: "2026-10-15",
        externalPaymentReference: null,
        privateNote: null,
        taxManualReason: null,
        confirmCompleted: true,
        confirmReceived: true,
        actorAdminUserId: OWNER_ID,
        actorRole: "owner_admin",
        isOwner: true,
        booking,
      })
    ).rejects.toThrow(/simulated financial_audit_log/);
    expect(await repo.findServiceVisitPaymentByVisitId(VISIT_ID)).toBeNull();
    expect((await repo.findServiceVisitById(VISIT_ID))!.status).toBe("scheduled");
  });

  it("cancels queued reminders/completion notifications", async () => {
    const { repo } = makeRepo();
    await repo.insertServiceVisitNotification({
      serviceVisitId: VISIT_ID,
      customerId: "cust-1",
      notificationType: "final_total_ready",
      channel: "email",
      scheduledSendAt: new Date(),
      idempotencyKey: "final-1",
    });
    await repo.insertServiceVisitNotification({
      serviceVisitId: VISIT_ID,
      customerId: "cust-1",
      notificationType: "reminder_24h",
      channel: "email",
      scheduledSendAt: new Date(),
      idempotencyKey: "rem-1",
    });

    await recordOutsidePayment(repo, {
      serviceVisitId: VISIT_ID,
      paymentMethodType: "zelle",
      serviceAmount: 435,
      taxAmount: 37,
      tipAmount: 0,
      totalReceived: 472,
      paymentReceivedOn: "2026-10-15",
      externalPaymentReference: null,
      privateNote: null,
      taxManualReason: null,
      confirmCompleted: true,
      confirmReceived: true,
      actorAdminUserId: OWNER_ID,
      actorRole: "owner_admin",
      isOwner: true,
      booking,
    });

    const notes = await repo.listServiceVisitNotifications(VISIT_ID);
    expect(notes.every((n) => n.state === "cancelled")).toBe(true);
  });
});
