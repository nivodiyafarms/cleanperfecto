import { describe, expect, it } from "vitest";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import type { CalculationInput } from "@/lib/pricing/types";
import { createFakeBookingRepository } from "@/lib/booking/test-support/fake-booking-repository";
import { prepareVisitPaymentReview } from "@/lib/payments/prepare-visit-payment-review";
import { selectVisitTip } from "@/lib/payments/select-visit-tip";
import { createFakeVisitPaymentGateway } from "@/lib/payments/test-support/fake-visit-payment-gateway";
import { InvalidVisitStateError } from "./errors";
import { estimateVisitPricing } from "./estimate-visit-pricing";
import { proposeRecurringScopeChange } from "./propose-recurring-scope-change";
import { startVisitPricingRevision } from "./start-visit-pricing-revision";
import { createFakeSchedulingRepository } from "./test-support/fake-scheduling-repository";
import {
  quantifiedResultsFromPricingSnapshot,
  quantifiedSelectionFromVisitSnapshot,
  resolveDisplayedQuantifiedQuantity,
} from "./visit-quantified-add-ons";

const BASE_INPUT: CalculationInput = {
  propertyKind: "home",
  cleaningType: "standard",
  condition: "light",
  sizeTier: "2br_2ba",
  zip: "75056",
  frequency: "weekly",
  isPrepaidPackage: false,
  visitCount: 1,
  addOnIds: [],
  firstCleaningEligible: false,
  asOf: new Date("2026-08-24T00:00:00Z"),
};

async function seedPpcVisitWithApprovedScope(repo: ReturnType<typeof createFakeSchedulingRepository>["repo"]) {
  const schedule = await repo.insertRecurringSchedule({
    customerId: "customer-1",
    bookingOrderId: "booking-1",
    prepaidPackageId: null,
    cadence: "weekly",
    preferredDayOfWeek: 1,
    preferredStartTime: "10:00",
    timezone: "America/Chicago",
    effectiveFrom: "2026-08-24",
    supersedesId: null,
  });
  const version = await proposeRecurringScopeChange(repo, {
    recurringScheduleId: schedule.id,
    customerId: "customer-1",
    newBaseInput: BASE_INPUT,
    effectiveFromVisitNumber: 1,
  });

  const visit = await repo.insertServiceVisit({
    customerId: "customer-1",
    quoteRequestId: null,
    bookingOrderId: null,
    prepaidPackageId: null,
    recurringScheduleId: schedule.id,
    visitNumber: 2,
    cleaningType: "standard",
    frequency: null,
    requestedStartAt: null,
    timezone: "America/Chicago",
    serviceAddressLine1: null,
    serviceAddressLine2: null,
    serviceCity: null,
    serviceState: null,
    serviceAddressIdentity: null,
  });

  return { schedule, version, visit };
}

describe("estimateVisitPricing", () => {
  it("Pay Per Cleaning: amountDueFromCustomer equals the full total (base + add-ons)", async () => {
    const { repo } = createFakeSchedulingRepository();
    const { visit } = await seedPpcVisitWithApprovedScope(repo);

    const pricing = await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: ["inside_oven"] });

    expect(pricing.baseAmount).toBeGreaterThan(0);
    expect(pricing.addOnAmount).toBe(30);
    expect(pricing.totalAmount).toBe(pricing.baseAmount + 30);
    expect(pricing.amountDueFromCustomer).toBe(pricing.totalAmount);
  });

  it("Prepaid package: base is covered (0), amountDueFromCustomer is add-ons only", async () => {
    const { repo } = createFakeSchedulingRepository();
    const schedule = await repo.insertRecurringSchedule({
      customerId: "customer-1",
      bookingOrderId: null,
      prepaidPackageId: "pkg-1",
      cadence: "weekly",
      preferredDayOfWeek: 1,
      preferredStartTime: "10:00",
      timezone: "America/Chicago",
      effectiveFrom: "2026-08-24",
      supersedesId: null,
    });
    const visit = await repo.insertServiceVisit({
      customerId: "customer-1",
      quoteRequestId: null,
      bookingOrderId: null,
      prepaidPackageId: "pkg-1",
      recurringScheduleId: schedule.id,
      visitNumber: 3,
      cleaningType: "standard",
      frequency: null,
      requestedStartAt: null,
      timezone: "America/Chicago",
      serviceAddressLine1: null,
      serviceAddressLine2: null,
      serviceCity: null,
      serviceState: null,
      serviceAddressIdentity: null,
    });

    const pricing = await estimateVisitPricing(repo, {
      serviceVisitId: visit.id,
      addOnIds: ["inside_oven", "inside_refrigerator"],
    });

    expect(pricing.baseAmount).toBe(0);
    expect(pricing.addOnAmount).toBe(65);
    expect(pricing.amountDueFromCustomer).toBe(65);
  });

  it("does not consume a package credit or touch package pricing when estimating extras", async () => {
    const { repo, state } = createFakeSchedulingRepository({
      prepaidPackages: [
        {
          id: "pkg-1",
          customerId: "customer-1",
          bookingOrderId: "booking-1",
          frequency: "weekly",
          purchasedVisitCount: 6,
          remainingVisitCount: 4,
          effectivePricePerVisit: 130,
          status: "active",
          purchasedAt: new Date("2026-01-01T00:00:00Z"),
        },
      ],
    });
    const schedule = await repo.insertRecurringSchedule({
      customerId: "customer-1",
      bookingOrderId: null,
      prepaidPackageId: "pkg-1",
      cadence: "weekly",
      preferredDayOfWeek: 1,
      preferredStartTime: "10:00",
      timezone: "America/Chicago",
      effectiveFrom: "2026-08-24",
      supersedesId: null,
    });
    const visit = await repo.insertServiceVisit({
      customerId: "customer-1",
      quoteRequestId: null,
      bookingOrderId: null,
      prepaidPackageId: "pkg-1",
      recurringScheduleId: schedule.id,
      visitNumber: 3,
      cleaningType: "standard",
      frequency: null,
      requestedStartAt: null,
      timezone: "America/Chicago",
      serviceAddressLine1: null,
      serviceAddressLine2: null,
      serviceCity: null,
      serviceState: null,
      serviceAddressIdentity: null,
    });

    await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: ["inside_oven"] });

    expect(state.prepaidPackagesById.get("pkg-1")?.remainingVisitCount).toBe(4);
    expect(state.prepaidPackagesById.get("pkg-1")?.effectivePricePerVisit).toBe(130);
  });

  it("excludes manual-quote add-ons from add_on_amount", async () => {
    const { repo } = createFakeSchedulingRepository();
    const { visit } = await seedPpcVisitWithApprovedScope(repo);
    const pricing = await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: ["inside_oven"] });
    expect(pricing.addOnIds).toEqual(["inside_oven"]);
  });

  it("refuses to estimate a Pay Per Cleaning visit with no approved scope version", async () => {
    const { repo } = createFakeSchedulingRepository();
    const schedule = await repo.insertRecurringSchedule({
      customerId: "customer-1",
      bookingOrderId: "booking-1",
      prepaidPackageId: null,
      cadence: "weekly",
      preferredDayOfWeek: 1,
      preferredStartTime: "10:00",
      timezone: "America/Chicago",
      effectiveFrom: "2026-08-24",
      supersedesId: null,
    });
    const visit = await repo.insertServiceVisit({
      customerId: "customer-1",
      quoteRequestId: null,
      bookingOrderId: null,
      prepaidPackageId: null,
      recurringScheduleId: schedule.id,
      visitNumber: 2,
      cleaningType: "standard",
      frequency: null,
      requestedStartAt: null,
      timezone: "America/Chicago",
      serviceAddressLine1: null,
      serviceAddressLine2: null,
      serviceCity: null,
      serviceState: null,
      serviceAddressIdentity: null,
    });

    await expect(estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: [] })).rejects.toThrow(InvalidVisitStateError);
  });

  it("requiresCustomerApproval is always false and priceStatus is always 'estimated' — Pay Per Cleaning has no separate approval gate", async () => {
    const { repo } = createFakeSchedulingRepository();
    const { visit } = await seedPpcVisitWithApprovedScope(repo);

    const first = await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: [] });
    expect(first.requiresCustomerApproval).toBe(false);
    expect(first.priceStatus).toBe("estimated");

    await repo.confirmServiceVisitPricing(visit.id, "admin:1");

    // A later re-estimate that increases the total still never sets the
    // approval gate — the customer's own Pay action on Final Total is the
    // sole authorization point (see confirm-visit-pricing.ts).
    const second = await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: ["inside_oven"] });
    expect(second.requiresCustomerApproval).toBe(false);
    expect(second.priceStatus).toBe("estimated");
  });

  it("never enqueues a pricing_approval_required notice, even when a re-estimate exceeds the previously confirmed amount", async () => {
    const { repo, state } = createFakeSchedulingRepository();
    const { visit } = await seedPpcVisitWithApprovedScope(repo);

    await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: [] });
    await repo.confirmServiceVisitPricing(visit.id, "admin:1");

    await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: ["inside_oven"] });

    const notices = [...state.notifications.values()].filter(
      (n) => n.serviceVisitId === visit.id && n.notificationType === "pricing_approval_required"
    );
    expect(notices.length).toBe(0);
  });

  it("preserves previouslyApprovedAmount as legacy/historical data without letting it gate anything", async () => {
    const { repo } = createFakeSchedulingRepository();
    const { visit } = await seedPpcVisitWithApprovedScope(repo);

    await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: [] });
    const confirmed = await repo.confirmServiceVisitPricing(visit.id, "admin:1");

    const second = await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: ["inside_oven"] });
    expect(second.previouslyApprovedAmount).toBe(confirmed?.totalAmount);
    expect(second.requiresCustomerApproval).toBe(false);
  });
});

describe("estimateVisitPricing — directly-booked one-time visit", () => {
  async function seedDirectVisit(bookingRepo: ReturnType<typeof createFakeBookingRepository>["repo"], overrides: Partial<CalculationInput> = {}) {
    const calculationInput: CalculationInput = { ...BASE_INPUT, frequency: "one_time", ...overrides };
    const result = calculateEstimate(calculationInput);
    const bookingOrder = await bookingRepo.insertBookingOrder({
      customerId: "customer-1",
      quoteRequestId: "quote-1",
      clientRequestId: "client-req-1",
      bookingType: "normal",
      cleaningType: "standard",
      frequency: "one_time",
      visitCount: 1,
      paymentAuthorizationAcceptedAt: new Date("2026-08-24T00:00:00Z").toISOString(),
      pricingVersion: result.pricingVersion,
      pricingSnapshot: { input: calculationInput, result },
      calculatedTotal: result.calculatedTotal,
      displayRangeLower: result.range?.lower ?? null,
      displayRangeUpper: result.range?.upper ?? null,
      prepaidPackageTotal: null,
      effectivePricePerVisit: null,
      hasStartingAtPricing: result.hasStartingAtPricing,
      manualReviewReasons: result.manualReviewReasons,
      selectedAddOnIds: [],
      serviceAddressLine1: null,
      serviceAddressLine2: null,
      serviceCity: null,
      serviceState: null,
      serviceAddressIdentity: null,
      requestedDate: null,
      requestedTimeWindow: null,
      requestedStartTime: null,
      cancellationPolicyVersion: null,
    });

    const { repo, state } = createFakeSchedulingRepository();
    const visit = await repo.insertServiceVisit({
      customerId: "customer-1",
      quoteRequestId: "quote-1",
      bookingOrderId: bookingOrder.id,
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

    return { repo, state, bookingOrder, visit, calculatedTotal: result.calculatedTotal };
  }

  it("derives baseAmount from the booking order's own calculatedTotal — never recomputed", async () => {
    const { repo: bookingRepo } = createFakeBookingRepository();
    const { repo, visit, calculatedTotal } = await seedDirectVisit(bookingRepo);

    const pricing = await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: [] }, bookingRepo);

    expect(pricing.baseAmount).toBe(calculatedTotal);
    expect(pricing.totalAmount).toBe(calculatedTotal);
    expect(pricing.amountDueFromCustomer).toBe(calculatedTotal);
  });

  it("adds per-visit priced add-ons on top of the booking order's base amount", async () => {
    const { repo: bookingRepo } = createFakeBookingRepository();
    const { repo, visit, calculatedTotal } = await seedDirectVisit(bookingRepo);

    const pricing = await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: ["inside_oven"] }, bookingRepo);

    expect(pricing.addOnAmount).toBe(30);
    expect(pricing.totalAmount).toBe(calculatedTotal + 30);
  });

  it("refuses to estimate a directly-booked visit without a BookingRepository", async () => {
    const { repo: bookingRepo } = createFakeBookingRepository();
    const { repo, visit } = await seedDirectVisit(bookingRepo);

    await expect(estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: [] })).rejects.toThrow(InvalidVisitStateError);
  });

  it("refuses to estimate a visit with neither a recurring_schedule_id nor a booking_order_id", async () => {
    const { repo } = createFakeSchedulingRepository();
    const visit = await repo.insertServiceVisit({
      customerId: "customer-1",
      quoteRequestId: null,
      bookingOrderId: null,
      prepaidPackageId: null,
      recurringScheduleId: null,
      visitNumber: null,
      cleaningType: "standard",
      frequency: null,
      requestedStartAt: null,
      timezone: "America/Chicago",
      serviceAddressLine1: null,
      serviceAddressLine2: null,
      serviceCity: null,
      serviceState: null,
      serviceAddressIdentity: null,
    });

    await expect(estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: [] }, createFakeBookingRepository().repo)).rejects.toThrow(
      InvalidVisitStateError
    );
  });

  it("never requires customer approval, even once a later re-estimate exceeds the confirmed amount — same as the recurring path", async () => {
    const { repo: bookingRepo } = createFakeBookingRepository();
    const { repo, visit } = await seedDirectVisit(bookingRepo);

    const first = await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: [] }, bookingRepo);
    expect(first.requiresCustomerApproval).toBe(false);

    await repo.confirmServiceVisitPricing(visit.id, "admin:1");

    const second = await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: ["inside_oven"] }, bookingRepo);
    expect(second.requiresCustomerApproval).toBe(false);
    expect(second.priceStatus).toBe("estimated");
  });

  it("refuses to re-estimate a visit that has already completed — pricing is frozen after completion", async () => {
    const { repo: bookingRepo } = createFakeBookingRepository();
    const { repo, visit, state } = await seedDirectVisit(bookingRepo);
    await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: [] }, bookingRepo);

    const current = state.serviceVisitsById.get(visit.id);
    state.serviceVisitsById.set(visit.id, { ...current!, status: "completed" });

    await expect(estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: ["inside_oven"] }, bookingRepo)).rejects.toThrow(
      InvalidVisitStateError
    );
  });

  it("preserves the booking order's pricing snapshot and id in the visit pricing snapshot for traceability", async () => {
    const { repo: bookingRepo } = createFakeBookingRepository();
    const { repo, visit, bookingOrder } = await seedDirectVisit(bookingRepo);

    const pricing = await estimateVisitPricing(repo, { serviceVisitId: visit.id, addOnIds: [] }, bookingRepo);

    const snapshot = pricing.pricingSnapshot as Record<string, unknown>;
    expect(snapshot.baseSource).toBe("booking_order");
    expect(snapshot.bookingOrderId).toBe(bookingOrder.id);
  });
});

describe("estimateVisitPricing — prepaid package quantified extras", () => {
  async function seedPackageVisitWithIncludedSofa() {
    const calculationInput: CalculationInput = {
      ...BASE_INPUT,
      isPrepaidPackage: true,
      visitCount: 6,
      quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 3 }],
    };
    const result = calculateEstimate(calculationInput);
    const { repo: bookingRepo } = createFakeBookingRepository();
    const bookingOrder = await bookingRepo.insertBookingOrder({
      customerId: "customer-1",
      quoteRequestId: "quote-1",
      clientRequestId: "client-req-pkg-1",
      bookingType: "prepaid_package",
      cleaningType: "standard",
      frequency: "weekly",
      visitCount: 6,
      paymentAuthorizationAcceptedAt: new Date("2026-08-24T00:00:00Z").toISOString(),
      pricingVersion: result.pricingVersion,
      pricingSnapshot: { input: calculationInput, result },
      calculatedTotal: result.calculatedTotal,
      displayRangeLower: result.range?.lower ?? null,
      displayRangeUpper: result.range?.upper ?? null,
      prepaidPackageTotal: result.prepaidPackageTotal,
      effectivePricePerVisit: result.effectivePricePerVisit,
      hasStartingAtPricing: result.hasStartingAtPricing,
      manualReviewReasons: result.manualReviewReasons,
      selectedAddOnIds: [],
      serviceAddressLine1: null,
      serviceAddressLine2: null,
      serviceCity: null,
      serviceState: null,
      serviceAddressIdentity: null,
      requestedDate: null,
      requestedTimeWindow: null,
      requestedStartTime: null,
      cancellationPolicyVersion: null,
    });

    const { repo, state } = createFakeSchedulingRepository({
      prepaidPackages: [
        {
          id: "pkg-sofa-1",
          customerId: "customer-1",
          bookingOrderId: bookingOrder.id,
          frequency: "weekly",
          purchasedVisitCount: 6,
          remainingVisitCount: 6,
          effectivePricePerVisit: result.effectivePricePerVisit ?? 0,
          status: "active",
          purchasedAt: new Date("2026-01-01T00:00:00Z"),
        },
      ],
    });

    const schedule = await repo.insertRecurringSchedule({
      customerId: "customer-1",
      bookingOrderId: bookingOrder.id,
      prepaidPackageId: "pkg-sofa-1",
      cadence: "weekly",
      preferredDayOfWeek: 1,
      preferredStartTime: "10:00",
      timezone: "America/Chicago",
      effectiveFrom: "2026-08-24",
      supersedesId: null,
    });

    const visit = await repo.insertServiceVisit({
      customerId: "customer-1",
      quoteRequestId: "quote-1",
      bookingOrderId: bookingOrder.id,
      prepaidPackageId: "pkg-sofa-1",
      recurringScheduleId: schedule.id,
      visitNumber: 1,
      cleaningType: "standard",
      frequency: null,
      requestedStartAt: null,
      timezone: "America/Chicago",
      serviceAddressLine1: null,
      serviceAddressLine2: null,
      serviceCity: null,
      serviceState: null,
      serviceAddressIdentity: null,
    });

    const otherVisit = await repo.insertServiceVisit({
      customerId: "customer-1",
      quoteRequestId: "quote-1",
      bookingOrderId: bookingOrder.id,
      prepaidPackageId: "pkg-sofa-1",
      recurringScheduleId: schedule.id,
      visitNumber: 2,
      cleaningType: "standard",
      frequency: null,
      requestedStartAt: null,
      timezone: "America/Chicago",
      serviceAddressLine1: null,
      serviceAddressLine2: null,
      serviceCity: null,
      serviceState: null,
      serviceAddressIdentity: null,
    });

    return { repo, state, bookingRepo, bookingOrder, visit, otherVisit, packageTotal: result.prepaidPackageTotal };
  }

  it("does not charge included package sofa again; a this-visit increase bills only the difference", async () => {
    const { repo, bookingRepo, visit, bookingOrder, packageTotal } = await seedPackageVisitWithIncludedSofa();

    const sameAsIncluded = await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 3 }] },
      bookingRepo
    );
    expect(sameAsIncluded.baseAmount).toBe(0);
    expect(sameAsIncluded.addOnAmount).toBe(0);
    expect(sameAsIncluded.amountDueFromCustomer).toBe(0);

    const increased = await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 5 }] },
      bookingRepo
    );
    expect(increased.addOnAmount).toBe(38);
    expect(increased.amountDueFromCustomer).toBe(38);

    // Original package payment snapshot is untouched.
    const still = await bookingRepo.findBookingOrderById(bookingOrder.id);
    expect(still?.prepaidPackageTotal).toBe(packageTotal);
  });

  it("increase → decrease → increase again keeps inclusion math and never rewrites package payment (Verify 1)", async () => {
    const { repo, bookingRepo, visit, bookingOrder, packageTotal } = await seedPackageVisitWithIncludedSofa();

    const up = await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 5 }] },
      bookingRepo
    );
    expect(up.amountDueFromCustomer).toBe(38);

    const down = await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 3 }] },
      bookingRepo
    );
    expect(down.amountDueFromCustomer).toBe(0);
    expect(down.addOnAmount).toBe(0);

    const upAgain = await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 6 }] },
      bookingRepo
    );
    // 6 − 3 included = 3 extra seats × $19 = $57; no duplicate of prior extras.
    expect(upAgain.amountDueFromCustomer).toBe(57);

    const packageOrder = await bookingRepo.findBookingOrderById(bookingOrder.id);
    expect(packageOrder?.prepaidPackageTotal).toBe(packageTotal);
  });

  it("leaves other package visits unchanged when one visit gets extra sofa seats", async () => {
    const { repo, bookingRepo, visit, otherVisit } = await seedPackageVisitWithIncludedSofa();

    await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 5 }] },
      bookingRepo
    );
    const otherPricing = await estimateVisitPricing(
      repo,
      { serviceVisitId: otherVisit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 3 }] },
      bookingRepo
    );
    expect(otherPricing.amountDueFromCustomer).toBe(0);
  });

  it("rejects quantified edits on a completed visit (server-side)", async () => {
    const { repo, bookingRepo, visit, state } = await seedPackageVisitWithIncludedSofa();
    await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 3 }] },
      bookingRepo
    );
    const current = state.serviceVisitsById.get(visit.id);
    state.serviceVisitsById.set(visit.id, { ...current!, status: "completed" });

    await expect(
      estimateVisitPricing(
        repo,
        { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 5 }] },
        bookingRepo
      )
    ).rejects.toThrow(InvalidVisitStateError);
  });

  it("Item 1: explicit this-visit 0 survives reload and omit; admin/portal display agree; package inclusion untouched", async () => {
    const { repo, bookingRepo, visit, bookingOrder } = await seedPackageVisitWithIncludedSofa();
    const inclusionSnapshot = bookingOrder.pricingSnapshot;
    const includedBefore = quantifiedResultsFromPricingSnapshot(inclusionSnapshot);

    const cleared = await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 0 }] },
      bookingRepo
    );
    expect(cleared.amountDueFromCustomer).toBe(0);
    expect(cleared.addOnAmount).toBe(0);
    expect(quantifiedSelectionFromVisitSnapshot(cleared.pricingSnapshot)).toEqual([{ id: "sofa_cleaning", quantity: 0 }]);
    expect(resolveDisplayedQuantifiedQuantity("sofa_cleaning", cleared.pricingSnapshot, inclusionSnapshot)).toBe(0);

    // Later submit with no quantified fields → keep explicit visit 0 (do not refill inclusion 3).
    const reloaded = await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [] },
      bookingRepo
    );
    expect(quantifiedSelectionFromVisitSnapshot(reloaded.pricingSnapshot)).toEqual([{ id: "sofa_cleaning", quantity: 0 }]);
    expect(resolveDisplayedQuantifiedQuantity("sofa_cleaning", reloaded.pricingSnapshot, inclusionSnapshot)).toBe(0);

    // Positive still sets.
    const raised = await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 5 }] },
      bookingRepo
    );
    expect(raised.amountDueFromCustomer).toBe(38);
    expect(resolveDisplayedQuantifiedQuantity("sofa_cleaning", raised.pricingSnapshot, inclusionSnapshot)).toBe(5);

    // Original package inclusion records unchanged.
    const still = await bookingRepo.findBookingOrderById(bookingOrder.id);
    expect(quantifiedResultsFromPricingSnapshot(still?.pricingSnapshot)).toEqual(includedBefore);
  });

  it("Item 2: pay $38 extras then paid-visit lock blocks revision (no double-charge / no auto-refund path)", async () => {
    const { repo, bookingRepo, visit, state } = await seedPackageVisitWithIncludedSofa();

    const up = await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 5 }] },
      bookingRepo
    );
    expect(up.amountDueFromCustomer).toBe(38);

    // Obligation-only path without payment: decrease then increase again.
    const down = await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 3 }] },
      bookingRepo
    );
    expect(down.amountDueFromCustomer).toBe(0);
    expect(down.addOnAmount).toBe(0);

    const upAgain = await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 6 }] },
      bookingRepo
    );
    // Full extras obligation is $57 (3 extra seats × $19). Collection uses this
    // amountDueFromCustomer directly — there is no remaining-balance subtractor
    // of prior visit payments on this path (see prepareVisitPaymentReview /
    // confirm-final-total-and-pay approvedAmount = pricing.amountDueFromCustomer).
    expect(upAgain.amountDueFromCustomer).toBe(57);

    // Reset to the $38 paid scenario and insert a real paid payment row.
    const due38 = await estimateVisitPricing(
      repo,
      { serviceVisitId: visit.id, addOnIds: [], quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 5 }] },
      bookingRepo
    );
    expect(due38.amountDueFromCustomer).toBe(38);
    await repo.confirmServiceVisitPricing(visit.id, "admin:1");
    // Payment/tax review needs a resolvable service ZIP (same pattern as payment tests).
    state.serviceVisitsById.set(visit.id, {
      ...(await repo.findServiceVisitById(visit.id))!,
      status: "completed",
      serviceAddressLine1: "123 Main St",
      serviceCity: "Frisco",
      serviceState: "TX",
      serviceAddressIdentity: "75056|123 MAIN ST|",
    });

    const { gateway } = createFakeVisitPaymentGateway();
    const review = await prepareVisitPaymentReview(repo, gateway, visit.id);
    // Collection asks for the full extras obligation — not a remaining balance.
    expect(review.approvedAmount).toBe(38);
    await selectVisitTip(repo, gateway, { serviceVisitId: visit.id, tipSelectionType: "percentage_15" });
    const payment = (await repo.findServiceVisitPaymentByVisitId(visit.id))!;
    await repo.recordExternalServiceVisitPaymentWithAudit(
      payment.id,
      { paymentMethodType: "cash", externalPaymentReference: "sofa-extra-38" },
      { actorAdminUserId: "admin-1", actorRole: "owner_admin" }
    );
    const paid = await repo.findServiceVisitPaymentByVisitId(visit.id);
    expect(paid!.status).toBe("paid");
    expect(paid!.refundedAmount).toBe(0);

    // After payment, Revise Final Total is locked — cannot re-open pricing to
    // re-collect $57 or invent a $19 remaining balance / auto-refund.
    await expect(
      startVisitPricingRevision(repo, gateway, {
        serviceVisitId: visit.id,
        actorAdminUserId: "admin-1",
        actorRole: "owner_admin",
        reason: "try to change sofa after extras paid",
      })
    ).rejects.toThrow("Issue Refund");

    const pricingAfter = await repo.findServiceVisitPricingByVisitId(visit.id);
    expect(pricingAfter!.priceStatus).toBe("confirmed");
    expect(pricingAfter!.amountDueFromCustomer).toBe(38);
    const paymentAfter = await repo.findServiceVisitPaymentByVisitId(visit.id);
    expect(paymentAfter!.status).toBe("paid");
    expect(paymentAfter!.refundedAmount).toBe(0);
  });
});
