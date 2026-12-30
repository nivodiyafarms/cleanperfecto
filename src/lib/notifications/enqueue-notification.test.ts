import { describe, expect, it } from "vitest";
import { createFakeSchedulingRepository } from "@/lib/scheduling/test-support/fake-scheduling-repository";
import { enqueueNotification } from "./enqueue-notification";

describe("enqueueNotification", () => {
  it("refuses suppressible types after an outside settlement (CP-24)", async () => {
    const { repo, state } = createFakeSchedulingRepository();
    const visit = await repo.insertServiceVisit({
      customerId: "customer-1",
      quoteRequestId: null,
      bookingOrderId: "booking-1",
      prepaidPackageId: null,
      recurringScheduleId: null,
      visitNumber: null,
      cleaningType: "standard",
      frequency: "one_time",
      requestedStartAt: null,
      timezone: "America/Chicago",
      serviceAddressLine1: null,
      serviceAddressLine2: null,
      serviceCity: null,
      serviceState: null,
      serviceAddressIdentity: null,
    });
    state.paymentsByVisitId.set(visit.id, {
      id: "pay-outside",
      serviceVisitId: visit.id,
      serviceVisitPricingId: "price-1",
      approvedAmount: 100,
      tipBasisAmount: 100,
      tipSelectionType: "custom",
      tipPercentage: null,
      tipAmount: 0,
      taxAmount: 0,
      totalAmount: 100,
      tipSelectedAt: new Date(),
      tipConfirmedAt: new Date(),
      taxLocationSnapshot: null,
      currency: "usd",
      paymentMethodType: "zelle",
      stripeCustomerId: null,
      stripePaymentMethodId: null,
      cardBrand: null,
      cardLast4: null,
      stripePaymentIntentId: null,
      stripeTaxCalculationId: null,
      taxCalculationExpiresAt: null,
      taxTransactionStatus: "not_applicable",
      stripeTaxTransactionId: null,
      taxTransactionFailureCode: null,
      taxTransactionFailureMessage: null,
      taxTransactionLastAttemptAt: null,
      externalPaymentReference: null,
      status: "paid",
      idempotencyKey: "outside-payment:v1",
      failureCode: null,
      failureMessage: null,
      refundedAmount: 0,
      refundedAt: null,
      paidAt: new Date(),
      paymentReceivedOn: "2026-10-15",
      taxSource: "manual",
      taxManualReason: null,
      recordedByAdminUserId: "admin-1",
      outsidePaymentPrivateNote: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const completed = await enqueueNotification(repo, {
      serviceVisitId: visit.id,
      customerId: "customer-1",
      notificationType: "completed",
      channel: "email",
      scheduledSendAt: new Date(),
      versionKey: "v1",
    });
    const confirmed = await enqueueNotification(repo, {
      serviceVisitId: visit.id,
      customerId: "customer-1",
      notificationType: "appointment_confirmed",
      channel: "email",
      scheduledSendAt: new Date(),
      versionKey: "v1",
    });
    const consent = await enqueueNotification(repo, {
      serviceVisitId: visit.id,
      customerId: "customer-1",
      notificationType: "consent_required",
      channel: "email",
      scheduledSendAt: new Date(),
      versionKey: "v1",
    });

    expect(completed.inserted).toBe(false);
    expect(confirmed.inserted).toBe(false);
    expect(consent.inserted).toBe(true);
  });

  it("inserts a pending row with a deterministic idempotency key", async () => {
    const { repo, state } = createFakeSchedulingRepository();
    const scheduledSendAt = new Date("2026-09-01T10:00:00Z");

    const result = await enqueueNotification(repo, {
      serviceVisitId: "visit-1",
      customerId: "customer-1",
      notificationType: "appointment_confirmed",
      channel: "email",
      scheduledSendAt,
      versionKey: "2026-09-01T10:00:00.000Z",
    });

    expect(result.inserted).toBe(true);
    const notification = [...state.notifications.values()][0];
    expect(notification.idempotencyKey).toBe("customer-1:visit-1:appointment_confirmed:email:2026-09-01T10:00:00.000Z");
    expect(notification.state).toBe("pending");
    expect(notification.customerId).toBe("customer-1");
  });

  it("uses customerId (not just serviceVisitId) in the key, so two customers' null-serviceVisitId requests never collide", async () => {
    const { repo, state } = createFakeSchedulingRepository();
    await enqueueNotification(repo, {
      serviceVisitId: null,
      customerId: "customer-a",
      notificationType: "consent_required",
      channel: "email",
      scheduledSendAt: new Date(),
      versionKey: "version-1",
    });
    await enqueueNotification(repo, {
      serviceVisitId: null,
      customerId: "customer-b",
      notificationType: "consent_required",
      channel: "email",
      scheduledSendAt: new Date(),
      versionKey: "version-1",
    });

    expect(state.notifications.size).toBe(2);
  });

  it("is idempotent — a repeated call with the same inputs never creates a duplicate row", async () => {
    const { repo, state } = createFakeSchedulingRepository();
    const input = {
      serviceVisitId: "visit-1",
      customerId: "customer-1",
      notificationType: "cancelled" as const,
      channel: "email" as const,
      scheduledSendAt: new Date(),
      versionKey: "v1",
    };

    const first = await enqueueNotification(repo, input);
    const second = await enqueueNotification(repo, input);

    expect(first.inserted).toBe(true);
    expect(second.inserted).toBe(false);
    expect(state.notifications.size).toBe(1);
  });

  it("a different versionKey mints a genuinely new row (never collides with a prior logical notification)", async () => {
    const { repo, state } = createFakeSchedulingRepository();
    await enqueueNotification(repo, {
      serviceVisitId: "visit-1",
      customerId: "customer-1",
      notificationType: "pricing_approval_required",
      channel: "email",
      scheduledSendAt: new Date(),
      versionKey: "150.00",
    });
    await enqueueNotification(repo, {
      serviceVisitId: "visit-1",
      customerId: "customer-1",
      notificationType: "pricing_approval_required",
      channel: "email",
      scheduledSendAt: new Date(),
      versionKey: "175.00",
    });

    expect(state.notifications.size).toBe(2);
  });
});
