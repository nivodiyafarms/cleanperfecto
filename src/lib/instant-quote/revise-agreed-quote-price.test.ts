import { describe, expect, it } from "vitest";
import type { AgreedQuoteInvitationRepository, AgreedQuoteInvitationRow, NewAgreedQuoteInvitationRow } from "./agreed-quote-invitation-repository";
import {
  classifyAgreedQuoteForEdit,
  isAgreedQuoteDeliveryActive,
  latestAgreedQuoteRevision,
  loadAgreedQuoteRevisionHistory,
  reviseAgreedQuotePrice,
  type AgreedQuoteRevisionStore,
  type AgreedQuoteSourceQuote,
} from "./revise-agreed-quote-price";
import { priceAgreedQuoteAddOns, readAgreedQuoteMeta } from "./agreed-quote-addons";
import { buildManualPricingSnapshot } from "./build-manual-pricing-snapshot";

const NOW = new Date("2026-12-25T12:00:00Z");
const FUTURE = new Date("2027-01-05T12:00:00Z").toISOString();
const PAST = new Date("2026-12-01T12:00:00Z").toISOString();

function invitation(overrides: Partial<AgreedQuoteInvitationRow> = {}): AgreedQuoteInvitationRow {
  return {
    id: "inv-1",
    quoteRequestId: "quote-1",
    customerId: "cust-1",
    createdByAdminUserId: "admin-1",
    status: "sent",
    clientRequestId: "cr-1",
    negotiationChannel: "phone",
    negotiationNotes: "called",
    agreedRequestedDate: null,
    agreedRequestedStartTime: null,
    resendCount: 1,
    lastSentAt: null,
    expiresAt: FUTURE,
    renewCount: 0,
    renewedAt: null,
    renewedByAdminUserId: null,
    supersedesInvitationId: null,
    supersededAt: null,
    bookingOrderId: null,
    checkoutStartedAt: null,
    completedAt: null,
    cancelledAt: null,
    cancelledByAdminUserId: null,
    createdAt: "2026-12-20T12:00:00Z",
    updatedAt: "2026-12-20T12:00:00Z",
    referralCode: null,
    ...overrides,
  };
}

const baseInput = {
  propertyKind: "home",
  cleaningType: "deep",
  condition: "moderate",
  sizeTier: "medium",
  rooms: { bedrooms: 3, fullBathrooms: 2, halfBathrooms: 0 },
  zip: "75013",
  frequency: "one_time",
  isPrepaidPackage: false,
  visitCount: 1,
  addOnIds: [],
  firstCleaningEligible: false,
};

function harness(rows: AgreedQuoteInvitationRow[], quotes: Record<string, AgreedQuoteSourceQuote>) {
  const invitations = rows.map((r) => ({ ...r }));
  let nextId = 100;
  const bookingsTouched: string[] = [];
  const repo = {
    async findAgreedQuoteInvitationById(id: string) {
      return invitations.find((r) => r.id === id) ?? null;
    },
    async supersedeAgreedQuoteInvitation(id: string, now: Date) {
      const row = invitations.find((r) => r.id === id);
      if (!row || !["pending_send", "sent"].includes(row.status)) return null;
      row.status = "superseded";
      row.supersededAt = now.toISOString();
      return { ...row };
    },
    async insertAgreedQuoteInvitation(row: NewAgreedQuoteInvitationRow) {
      const created = invitation({
        ...row,
        id: `inv-${nextId++}`,
        status: "pending_send",
        createdAt: new Date(NOW.getTime() + nextId).toISOString(),
      });
      invitations.push(created);
      return created;
    },
  } as unknown as AgreedQuoteInvitationRepository;

  const store: AgreedQuoteRevisionStore = {
    async loadQuote(id) {
      return quotes[id] ? structuredClone(quotes[id]) : null;
    },
    async insertQuote(row) {
      quotes[row.id as string] = { id: row.id as string, row: structuredClone(row), pricingSnapshot: row.pricing_snapshot as AgreedQuoteSourceQuote["pricingSnapshot"] };
      return { ok: true };
    },
    async listRevisionsOf(id) {
      return invitations.filter((r) => r.supersedesInvitationId === id).map((r) => ({ ...r }));
    },
    async findRevisionChildren(ids) {
      return invitations.filter((r) => r.supersedesInvitationId && ids.includes(r.supersedesInvitationId)).map((r) => ({ ...r }));
    },
    async cancelDuplicateRevision(id, now) {
      const row = invitations.find((r) => r.id === id);
      if (row && row.status === "pending_send") {
        row.status = "cancelled";
        row.cancelledAt = now.toISOString();
      }
    },
  };
  return { repo, store, invitations, quotes, bookingsTouched };
}

function sourceQuote(total = 300, meta?: Record<string, unknown>): AgreedQuoteSourceQuote {
  const result = buildManualPricingSnapshot({ calculationInput: baseInput as never, agreedTotal: total, scopeAddOnIds: [], asOf: NOW });
  return {
    id: "quote-1",
    row: {
      id: "quote-1",
      name: "Jane",
      phone: null,
      email: "jane@example.com",
      zip: "75013",
      property_type: "home",
      customer_id: "cust-1",
      cleaning_type: "deep",
      service_address_line1: "1 Main St",
      bedrooms: 3,
    },
    pricingSnapshot: { input: { ...baseInput }, result: result as unknown as Record<string, unknown>, ...(meta ? { agreedQuote: meta } : {}) },
  };
}

const reviseInput = {
  invitationId: "inv-1",
  revisedBasePrice: 325,
  revisionReason: "Added oven",
  addOnIds: [],
  quantifiedAddOns: [],
  customAddOns: [],
  createdByAdminUserId: "admin-1",
};

describe("reviseAgreedQuotePrice", () => {
  it("revises a sent quote: supersedes the original and creates a new linked invitation without sending", async () => {
    const h = harness([invitation()], { "quote-1": sourceQuote() });
    const before = structuredClone(h.quotes["quote-1"]);
    const result = await reviseAgreedQuotePrice(h.repo, h.store, reviseInput, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(h.invitations.find((r) => r.id === "inv-1")?.status).toBe("superseded");
    const revision = h.invitations.find((r) => r.id === result.invitationId)!;
    expect(revision.status).toBe("pending_send");
    expect(revision.supersedesInvitationId).toBe("inv-1");
    expect(revision.clientRequestId).not.toBe("cr-1");
    expect(new Date(revision.expiresAt).getTime()).toBe(NOW.getTime() + 14 * 24 * 60 * 60 * 1000);
    expect(h.quotes["quote-1"]).toEqual(before);
    const meta = readAgreedQuoteMeta(h.quotes[result.quoteId].pricingSnapshot);
    expect(meta?.revisionReason).toBe("Added oven");
    expect(meta?.parentInvitationId).toBe("inv-1");
    expect(meta?.rootInvitationId).toBe("inv-1");
    expect(h.quotes[result.quoteId].row.service_address_line1).toBe("1 Main St");
    expect(result.total).toBe(325);
  });

  it("revises a pending quote the same way", async () => {
    const h = harness([invitation({ status: "pending_send" })], { "quote-1": sourceQuote() });
    const result = await reviseAgreedQuotePrice(h.repo, h.store, reviseInput, NOW);
    expect(result.ok).toBe(true);
    expect(h.invitations[0].status).toBe("superseded");
  });

  it("revises an expired quote while preserving the expired record unchanged", async () => {
    const h = harness([invitation({ expiresAt: PAST })], { "quote-1": sourceQuote() });
    const result = await reviseAgreedQuotePrice(h.repo, h.store, reviseInput, NOW);
    expect(result.ok).toBe(true);
    expect(h.invitations[0].status).toBe("sent");
    expect(h.invitations[0].expiresAt).toBe(PAST);
    expect(h.invitations[0].supersededAt).toBeNull();
  });

  it("revises an accepted quote without touching the accepted agreement or its booking", async () => {
    const h = harness([invitation({ status: "completed", bookingOrderId: "booking-1", completedAt: PAST })], { "quote-1": sourceQuote() });
    const before = structuredClone(h.invitations[0]);
    const result = await reviseAgreedQuotePrice(h.repo, h.store, reviseInput, NOW);
    expect(result.ok).toBe(true);
    expect(h.invitations[0]).toEqual(before);
    if (result.ok) expect(h.invitations.find((r) => r.id === result.invitationId)?.bookingOrderId).toBeNull();
  });

  it("refuses to edit superseded, cancelled, or checkout-in-progress quotes", async () => {
    for (const status of ["superseded", "cancelled", "checkout_in_progress"] as const) {
      const h = harness([invitation({ status })], { "quote-1": sourceQuote() });
      expect(await reviseAgreedQuotePrice(h.repo, h.store, reviseInput, NOW)).toMatchObject({ ok: false, reason: "not_editable" });
      expect(h.invitations).toHaveLength(1);
    }
  });

  it("makes the old superseded link un-acceptable (claim only allows sent/checkout_in_progress)", async () => {
    const h = harness([invitation()], { "quote-1": sourceQuote() });
    await reviseAgreedQuotePrice(h.repo, h.store, reviseInput, NOW);
    const old = h.invitations[0];
    expect(["sent", "checkout_in_progress"]).not.toContain(old.status);
    expect(isAgreedQuoteDeliveryActive(old, NOW)).toBe(false);
  });

  it("prevents a second concurrent revision of a live quote", async () => {
    const h = harness([invitation()], { "quote-1": sourceQuote() });
    const [a, b] = await Promise.all([
      reviseAgreedQuotePrice(h.repo, h.store, reviseInput, NOW),
      reviseAgreedQuotePrice(h.repo, h.store, { ...reviseInput, revisedBasePrice: 340 }, NOW),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(h.invitations.filter((r) => r.supersedesInvitationId === "inv-1")).toHaveLength(1);
  });

  it("prevents duplicate revisions of an accepted quote", async () => {
    const h = harness([invitation({ status: "completed" })], { "quote-1": sourceQuote() });
    expect((await reviseAgreedQuotePrice(h.repo, h.store, reviseInput, NOW)).ok).toBe(true);
    expect(await reviseAgreedQuotePrice(h.repo, h.store, reviseInput, NOW)).toMatchObject({ ok: false, reason: "concurrent_revision" });
  });

  it("adds standard, quantified, and custom Other add-ons on top of the revised price, with no promo discount", async () => {
    const h = harness([invitation()], { "quote-1": sourceQuote() });
    const result = await reviseAgreedQuotePrice(
      h.repo,
      h.store,
      {
        ...reviseInput,
        revisedBasePrice: 300,
        addOnIds: ["inside_oven", "inside_refrigerator", "refrigerator_oven_bundle"],
        quantifiedAddOns: [{ id: "sofa_cleaning", quantity: 2 }],
        customAddOns: [{ label: "Extra wall cleaning", amount: 40 }],
      },
      NOW
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // bundle 55 (components dropped) + sofa 2x19 + custom 40 = 133
    expect(result.total).toBe(433);
    const snap = h.quotes[result.quoteId].pricingSnapshot!;
    const res = snap.result as { calculatedTotal: number; firstCleaningDiscount: number; discountProgram: string; range: { lower: number; upper: number } };
    expect(res.calculatedTotal).toBe(433);
    expect(res.firstCleaningDiscount).toBe(0);
    expect(res.discountProgram).toBe("none");
    expect(res.range).toEqual({ lower: 433, upper: 433 });
    const meta = readAgreedQuoteMeta(snap)!;
    expect(meta.customAddOns).toEqual([{ label: "Extra wall cleaning", amount: 40 }]);
    expect(meta.baseAgreedPrice).toBe(300);
  });

  it("rejects invalid custom add-ons and non-positive prices", async () => {
    const h = harness([invitation()], { "quote-1": sourceQuote() });
    expect(await reviseAgreedQuotePrice(h.repo, h.store, { ...reviseInput, customAddOns: [{ label: "", amount: 10 }] }, NOW)).toMatchObject({ ok: false, reason: "validation" });
    expect(await reviseAgreedQuotePrice(h.repo, h.store, { ...reviseInput, revisedBasePrice: 0 }, NOW)).toMatchObject({ ok: false, reason: "validation" });
  });

  it("builds revision history oldest first and points to the latest revision", async () => {
    const h = harness([invitation()], { "quote-1": sourceQuote() });
    const first = await reviseAgreedQuotePrice(h.repo, h.store, reviseInput, NOW);
    if (!first.ok) throw new Error("revision failed");
    const history = await loadAgreedQuoteRevisionHistory(h.repo, h.store, "inv-1");
    expect(history.map((e) => e.invitation.id)).toEqual(["inv-1", first.invitationId]);
    expect(history[1].revisionReason).toBe("Added oven");
    expect(history[1].total).toBe(325);
    expect(latestAgreedQuoteRevision(history)?.id).toBe(first.invitationId);
  });
});

describe("agreed quote add-on pricing and edit states", () => {
  it("prices add-ons like the visit review", () => {
    const priced = priceAgreedQuoteAddOns({
      addOnIds: ["inside_oven"],
      quantifiedAddOns: [{ id: "interior_window_detailing", quantity: 3 }],
      customAddOns: [{ label: " Garage sweep ", amount: 25.005 }],
    });
    expect(priced.pricedAddOns.map((l) => l.amount)).toEqual([30]);
    expect(priced.quantifiedAddOns[0].amount).toBe(30);
    expect(priced.customAddOns[0].label).toBe("Garage sweep");
    expect(priced.addOnsTotal).toBe(85.01);
  });

  it("classifies edit and delivery states", () => {
    expect(classifyAgreedQuoteForEdit({ status: "sent", expiresAt: FUTURE }, NOW)).toBe("editable_live");
    expect(classifyAgreedQuoteForEdit({ status: "sent", expiresAt: PAST }, NOW)).toBe("editable_preserved");
    expect(classifyAgreedQuoteForEdit({ status: "completed", expiresAt: FUTURE }, NOW)).toBe("editable_preserved");
    expect(classifyAgreedQuoteForEdit({ status: "superseded", expiresAt: FUTURE }, NOW)).toBe("replaced");
    expect(classifyAgreedQuoteForEdit({ status: "cancelled", expiresAt: FUTURE }, NOW)).toBe("cancelled");
    expect(isAgreedQuoteDeliveryActive({ status: "pending_send", expiresAt: FUTURE }, NOW)).toBe(true);
    expect(isAgreedQuoteDeliveryActive({ status: "sent", expiresAt: PAST }, NOW)).toBe(false);
    expect(isAgreedQuoteDeliveryActive({ status: "completed", expiresAt: FUTURE }, NOW)).toBe(false);
    expect(isAgreedQuoteDeliveryActive({ status: "superseded", expiresAt: FUTURE }, NOW)).toBe(false);
  });
});
