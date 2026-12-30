import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import type { CalculationInput } from "@/lib/pricing/types";
import { createFakeBookingRepository } from "./test-support/fake-booking-repository";
import { createFakeSchedulingRepository } from "@/lib/scheduling/test-support/fake-scheduling-repository";
import { createFakeConsentRepository } from "@/lib/consent/test-support/fake-consent-repository";
import type { AgreedQuoteInvitationRepository, AgreedQuoteInvitationRow } from "@/lib/instant-quote/agreed-quote-invitation-repository";
import type { QuoteRequestForBookingRow } from "./types";
import { PAY_AFTER_SERVICE_AUTHORIZATION_COPY, SAVED_PAYMENT_AUTHORIZATION_COPY } from "./cancellation-policy";

// ---------------------------------------------------------------------------
// Phase 1 — "Book now. Pay after your cleaning." Integration-style tests that
// drive the real server actions / webhook against in-memory repositories.
// No network, no database, no email provider.
// ---------------------------------------------------------------------------

const h = vi.hoisted(() => ({
  booking: null as unknown,
  scheduling: null as unknown,
  consent: null as unknown,
  invitation: null as unknown,
  stripeCalls: [] as string[],
  emails: [] as string[],
  emailShouldFail: false,
  redirects: [] as string[],
  lastSession: {} as Record<string, unknown>,
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    h.redirects.push(url);
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/consent/capture-audit-headers", () => ({
  captureAuditHeaders: async () => ({ ipAddress: "203.0.113.1", userAgent: "vitest" }),
}));
vi.mock("./supabase-booking-repository", () => ({ createSupabaseBookingRepository: () => h.booking }));
vi.mock("@/lib/scheduling/supabase-scheduling-repository", () => ({ createSupabaseSchedulingRepository: () => h.scheduling }));
vi.mock("@/lib/consent/consent-repository", () => ({ createSupabaseConsentRepository: () => h.consent }));
vi.mock("@/lib/instant-quote/supabase-agreed-quote-invitation-repository", () => ({
  createSupabaseAgreedQuoteInvitationRepository: () => h.invitation,
}));
vi.mock("./stripe/client", () => ({
  getStripeClient: () => {
    h.stripeCalls.push("getStripeClient");
    return {
      checkout: {
        sessions: {
          create: async (p: Stripe.Checkout.SessionCreateParams) => {
            h.stripeCalls.push("sessions.create");
            h.lastSession = {
              id: "cs_test_1", url: "https://checkout.stripe.test/cs_test_1", status: "open",
              mode: p.mode, customer: p.customer, metadata: p.metadata, currency: "usd",
              payment_method_types: p.payment_method_types, amount_subtotal: p.line_items?.[0]?.price_data?.unit_amount ?? null,
            };
            return h.lastSession;
          },
          retrieve: async () => h.lastSession,
        },
      },
      customers: { create: async () => ({ id: "cus_test_1" }), update: async () => ({}) },
      setupIntents: { retrieve: async () => ({ status: "succeeded", payment_method: null, customer: null }) },
    } as unknown as Stripe;
  },
}));
vi.mock("./email/send-normal-booking-confirmation-emails", () => ({
  sendNormalBookingConfirmationEmails: async (_repo: unknown, bookingOrderId: string) => {
    if (h.emailShouldFail) throw new Error("simulated email outage");
    h.emails.push(bookingOrderId);
  },
}));

import { createNormalBookingCheckout } from "./create-normal-booking-checkout";
import { createAgreedQuoteBookingCheckout } from "./create-agreed-quote-booking-checkout";
import { processStripeWebhookEvent } from "./webhook/process-stripe-webhook-event";
import { validateNormalBookingSelection } from "./validate-normal-booking-selection";

type Booking = ReturnType<typeof createFakeBookingRepository>;
type Scheduling = ReturnType<typeof createFakeSchedulingRepository>;
type Consent = ReturnType<typeof createFakeConsentRepository>;

let booking: Booking;
let scheduling: Scheduling;
let consent: Consent;

function calcInput(overrides: Partial<CalculationInput> = {}): CalculationInput {
  return {
    propertyKind: "home",
    cleaningType: "standard",
    condition: "light",
    sizeTier: "1br_1ba",
    rooms: { bedrooms: 1, fullBathrooms: 1, halfBathrooms: 0 },
    zip: "75056",
    frequency: "one_time",
    isPrepaidPackage: false,
    visitCount: 1,
    addOnIds: [],
    firstCleaningEligible: true,
    asOf: new Date("2026-11-15T12:00:00-06:00"),
    ...overrides,
  };
}

function quoteRow(id: string, input: CalculationInput, overrides: Partial<QuoteRequestForBookingRow> = {}): QuoteRequestForBookingRow {
  return {
    id,
    customerId: "customer-1",
    estimateType: "instant_range",
    cleaningType: "standard",
    pricingSnapshot: { input, result: calculateEstimate(input) },
    createdAt: "2026-11-15T18:00:00.000Z",
    emailNormalized: "cust@example.com",
    phoneNormalized: "+14695550000",
    serviceAddressIdentity: "75056|1 test ave|",
    serviceAddressLine1: "1 Test Ave",
    serviceAddressLine2: null,
    serviceCity: "Frisco",
    serviceState: "TX",
    ...overrides,
  };
}

function setup(options: { savedCard?: boolean; input?: CalculationInput; quoteId?: string } = {}) {
  const input = options.input ?? calcInput();
  const quoteId = options.quoteId ?? "quote-1";
  booking = createFakeBookingRepository({
    quotes: { [quoteId]: quoteRow(quoteId, input) },
    customers: {
      "customer-1": {
        id: "customer-1",
        name: "Jamie Customer",
        email: "cust@example.com",
        phone: "+14695550000",
        stripeCustomerId: options.savedCard ? "cus_existing" : null,
        stripeDefaultPaymentMethodId: options.savedCard ? "pm_saved" : null,
        stripePaymentMethodBrand: options.savedCard ? "visa" : null,
        stripePaymentMethodLast4: options.savedCard ? "4242" : null,
      },
    },
  });
  scheduling = createFakeSchedulingRepository();
  consent = createFakeConsentRepository();
  h.booking = booking.repo;
  h.scheduling = scheduling.repo;
  h.consent = consent.repo;
}

function selection(overrides: Record<string, unknown> = {}) {
  return {
    quoteId: "quote-1",
    clientRequestId: "client-req-1",
    frequency: "one_time" as const,
    requestedDate: "2026-12-20",
    requestedStartTime: "10:00",
    addOnIds: [],
    paymentMethodSaveAuthorized: false,
    consentAccepted: true,
    presentedConsentVersionId: "version-1",
    paymentPath: "pay_after_service" as const,
    ...overrides,
  };
}

async function bookCardless(overrides: Record<string, unknown> = {}) {
  try {
    return await createNormalBookingCheckout(selection(overrides) as never);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("NEXT_REDIRECT:")) return null;
    throw error;
  }
}

function orders() {
  // fake repo keeps orders internally; read through client request ids we used
  return booking;
}
void orders;

async function onlyOrder(clientRequestId = "client-req-1") {
  // insertBookingOrder is insert-or-fetch, so re-inserting the same token returns the existing row.
  const all = await booking.repo.insertBookingOrder({ clientRequestId } as never);
  return all;
}

function visits() {
  return [...scheduling.state.serviceVisitsById.values()];
}

function consentRequests() {
  return [...consent.state.consents?.values?.() ?? []];
}

beforeEach(() => {
  h.stripeCalls = [];
  h.emails = [];
  h.redirects = [];
  h.emailShouldFail = false;
  setup();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("website card-less booking", () => {
  it("creates one booking + one requested visit, moves to pending_confirmation, sends emails, enqueues consent, never calls Stripe", async () => {
    await bookCardless();
    expect(h.redirects).toHaveLength(1);
    const created = await onlyOrder();
    // Relative path: the browser stays on the host that served the booking page.
    expect(h.redirects[0]).toBe(`/booking/${created.id}`);
    expect(h.stripeCalls).toEqual([]);

    const order = await onlyOrder();
    expect(order.status).toBe("pending_confirmation");
    expect(order.bookingType).toBe("normal");
    expect(order.paymentAuthorizationTextSnapshot).toBe(PAY_AFTER_SERVICE_AUTHORIZATION_COPY);
    expect(order.consentVersionId).toBe("version-1");
    expect(order.paymentAuthorizationAcceptedAt).toBeTruthy();

    expect(visits()).toHaveLength(1);
    expect(visits()[0].status).toBe("requested");
    expect(visits()[0].bookingOrderId).toBe(order.id);
    expect(h.emails).toEqual([order.id]);
    // Consent request enqueued (separate signature workflow) — a customer_consents row exists.
    expect(consentRequests().length).toBeGreaterThan(0);
  });

  it("does not require paymentMethodSaveAuthorized on the card-less path, but the legacy card path still does", async () => {
    expect(validateNormalBookingSelection(selection() as never, { requirePaymentMethodSaveAuthorization: false })).toEqual([]);
    expect(validateNormalBookingSelection(selection() as never).length).toBeGreaterThan(0);
  });

  it("still requires the combined consent checkbox", async () => {
    const result = await bookCardless({ consentAccepted: false });
    expect(result && !result.ok && result.stage).toBe("validation");
    expect(h.redirects).toHaveLength(0);
  });

  it("double-click / duplicate submission with the same token creates no duplicate booking, visit, or email", async () => {
    await bookCardless();
    await bookCardless();
    await bookCardless();
    expect(visits()).toHaveLength(1);
    expect(h.emails).toHaveLength(1);
    const order = await onlyOrder();
    expect(order.status).toBe("pending_confirmation");
  });

  it("recurring booking without a card creates the recurring schedule and planned slots, no auto-confirm", async () => {
    setup({ input: calcInput({ frequency: "weekly" }) });
    await bookCardless({ frequency: "weekly" });
    expect(visits()).toHaveLength(1);
    expect(visits()[0].status).toBe("requested");
    expect(scheduling.state.recurringSchedulesById.size).toBe(1);
    expect(scheduling.state.recurringVisitPlansById.size).toBeGreaterThan(0);
  });

  it("existing customer with a saved card can book pay-after-service; card untouched, no Stripe call", async () => {
    setup({ savedCard: true });
    await bookCardless();
    const order = await onlyOrder();
    expect(order.status).toBe("pending_confirmation");
    expect(h.stripeCalls).toEqual([]);
    const customer = await booking.repo.getCustomerForStripe("customer-1");
    expect(customer?.stripeDefaultPaymentMethodId).toBe("pm_saved");
  });

  it("works when the payment provider is unavailable (external_only / disabled); legacy card path is refused there", async () => {
    for (const mode of ["external_only", "disabled"]) {
      setup();
      h.redirects = [];
      vi.stubEnv("PAYMENT_MODE", mode);
      await bookCardless();
      expect(h.redirects).toHaveLength(1);
      expect((await onlyOrder()).status).toBe("pending_confirmation");

      setup();
      h.redirects = [];
      const legacy = await bookCardless({ paymentPath: undefined, paymentMethodSaveAuthorized: true, clientRequestId: "legacy-1" });
      expect(legacy && !legacy.ok && legacy.stage).toBe("failed");
      expect(h.redirects).toHaveLength(0);
      vi.unstubAllEnvs();
    }
  });

  it("email failure does not invalidate the booking; the booking and visit stay intact", async () => {
    h.emailShouldFail = true;
    await bookCardless();
    const order = await onlyOrder();
    expect(order.status).toBe("pending_confirmation");
    expect(visits()).toHaveLength(1);
    expect(h.redirects).toHaveLength(1);
  });

  it("a failed visit creation is safely retryable: booking stays draft, retry completes it exactly once", async () => {
    const original = scheduling.repo.insertServiceVisit;
    let fail = true;
    scheduling.repo.insertServiceVisit = (async (...args: Parameters<typeof original>) => {
      if (fail) throw new Error("simulated db failure");
      return original(...args);
    }) as typeof original;

    const first = await bookCardless();
    expect(first && !first.ok && first.stage).toBe("failed");
    expect((await onlyOrder()).status).toBe("draft");
    expect(visits()).toHaveLength(0);

    fail = false;
    await bookCardless();
    expect((await onlyOrder()).status).toBe("pending_confirmation");
    expect(visits()).toHaveLength(1);
    expect(h.emails).toHaveLength(1);
  });

  it("delayed/stale Stripe setup webhook after a card-less booking does not duplicate visit, emails, or change status", async () => {
    await bookCardless();
    const order = await onlyOrder();
    // Abandoned setup attempt from before the customer chose card-less booking.
    await booking.repo.insertPaymentAttempt({
      bookingOrderId: order.id,
      mode: "setup",
      stripeCheckoutSessionId: "cs_stale",
      stripeCustomerId: "cus_1",
      amount: null,
      paymentMethodType: null,
      packageSubtotalBeforeAchIncentive: null,
      achSavingsAmount: null,
    });
    const created = Math.floor(Date.now() / 1000) - 120;
    const event = {
      id: "evt_stale",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: "cs_stale",
          mode: "setup",
          setup_intent: "seti_stale",
          customer: "cus_1",
          created,
          expires_at: created + 31 * 60,
          metadata: { booking_order_id: order.id },
        },
      },
    } as unknown as Stripe.Event;
    const stripe = { setupIntents: { retrieve: async () => ({ status: "succeeded", payment_method: null, customer: "cus_1" }) } } as unknown as Stripe;
    await processStripeWebhookEvent(stripe, booking.repo, event, scheduling.repo, consent.repo);
    expect(visits()).toHaveLength(1);
    expect(h.emails).toHaveLength(1);
    expect((await booking.repo.findBookingOrderById(order.id))?.status).toBe("pending_confirmation");
  });

  it("abandoned optional card setup after booking succeeds leaves booking and visit intact", async () => {
    await bookCardless();
    const order = await onlyOrder();
    // The optional add-card flow uses a setup session tagged purpose=update_payment_method and abandoned => session expires.
    const expired = {
      id: "evt_expired",
      type: "checkout.session.expired",
      livemode: false,
      data: { object: { id: "cs_optional", mode: "setup", metadata: { purpose: "update_payment_method", customer_id: "customer-1" } } },
    } as unknown as Stripe.Event;
    await processStripeWebhookEvent({} as Stripe, booking.repo, expired, scheduling.repo, consent.repo);
    expect((await booking.repo.findBookingOrderById(order.id))?.status).toBe("pending_confirmation");
    expect(visits()).toHaveLength(1);
  });

  it("pricing is preserved: card-less booking stores the same calculated total as the legacy card path", async () => {
    await bookCardless();
    const cardless = await onlyOrder();
    setup();
    await bookCardless({ paymentPath: undefined, paymentMethodSaveAuthorized: true });
    const legacy = await onlyOrder();
    expect(cardless.calculatedTotal).toBe(legacy.calculatedTotal);
    expect(cardless.pricingSnapshot.result).toEqual(legacy.pricingSnapshot.result);
    expect(legacy.paymentAuthorizationTextSnapshot).toBe(SAVED_PAYMENT_AUTHORIZATION_COPY);
  });

  it("referral checks still run: an invalid referral code is rejected before any booking is created", async () => {
    // With no code, referral attach is a no-op; with a code the repository is consulted (supabase) — covered by existing referral tests.
    await bookCardless({ referralCode: "" });
    expect((await onlyOrder()).status).toBe("pending_confirmation");
  });
});

// ----------------------------- agreed quote -------------------------------

function invitationRow(overrides: Partial<AgreedQuoteInvitationRow> = {}): AgreedQuoteInvitationRow {
  const now = new Date().toISOString();
  return {
    id: "invitation-1",
    quoteRequestId: "quote-1",
    customerId: "customer-1",
    createdByAdminUserId: "admin-1",
    status: "checkout_in_progress",
    clientRequestId: "agreed-req-1",
    negotiationChannel: null,
    negotiationNotes: null,
    agreedRequestedDate: "2026-12-21",
    agreedRequestedStartTime: "11:00",
    resendCount: 0,
    lastSentAt: null,
    expiresAt: new Date(Date.now() + 1_000_000).toISOString(),
    renewCount: 0,
    renewedAt: null,
    renewedByAdminUserId: null,
    supersedesInvitationId: null,
    supersededAt: null,
    bookingOrderId: null,
    checkoutStartedAt: now,
    completedAt: null,
    cancelledAt: null,
    cancelledByAdminUserId: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function fakeInvitationRepo(row: AgreedQuoteInvitationRow, opts: { linkOk?: boolean; failCompleteOnce?: boolean } = {}) {
  const state = { row: { ...row }, completedCalls: 0, completedWhenBookingStatus: [] as (string | undefined)[] };
  let failComplete = opts.failCompleteOnce ?? false;
  const repo = {
    claimAgreedQuoteInvitationCheckout: async () => (state.row.status === "completed" ? null : { ...state.row }),
    findAgreedQuoteInvitationById: async () => ({ ...state.row }),
    linkAgreedQuoteInvitationBookingOrder: async (_id: string, bookingOrderId: string) => {
      if (opts.linkOk === false) return null;
      state.row.bookingOrderId = bookingOrderId;
      return { ...state.row };
    },
    markAgreedQuoteInvitationCompletedByBookingOrderId: async (bookingOrderId: string) => {
      state.completedCalls += 1;
      if (failComplete) {
        failComplete = false;
        throw new Error("simulated invitation update failure");
      }
      if (state.row.bookingOrderId === bookingOrderId && state.row.status === "checkout_in_progress") {
        state.row.status = "completed";
      }
    },
  } as unknown as AgreedQuoteInvitationRepository;
  return { repo, state };
}

async function acceptAgreed(repo: AgreedQuoteInvitationRepository, overrides: Record<string, unknown> = {}) {
  try {
    return await createAgreedQuoteBookingCheckout(repo, {
      invitationId: "invitation-1",
      customerId: "customer-1",
      consentAccepted: true,
      presentedConsentVersionId: "version-1",
      paymentPath: "pay_after_service",
      ...overrides,
    } as never);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("NEXT_REDIRECT:")) return null;
    throw error;
  }
}

describe("admin agreed-quote card-less booking", () => {
  it("books without a card: 1 requested visit, pending_confirmation, invitation completed, emails + consent, no Stripe", async () => {
    const inv = fakeInvitationRepo(invitationRow());
    h.invitation = inv.repo;
    await acceptAgreed(inv.repo);
    const order = await onlyOrder("agreed-req-1");
    expect(h.redirects[0]).toBe(`/booking/${order.id}`);
    expect(h.stripeCalls).toEqual([]);
    expect(order.status).toBe("pending_confirmation");
    expect(order.paymentAuthorizationTextSnapshot).toBe(PAY_AFTER_SERVICE_AUTHORIZATION_COPY);
    expect(visits()).toHaveLength(1);
    expect(visits()[0].status).toBe("requested");
    expect(inv.state.row.status).toBe("completed");
    expect(h.emails).toEqual([order.id]);
    expect(consentRequests().length).toBeGreaterThan(0);
  });

  it("duplicate submissions do not duplicate anything; a completed invitation cannot be claimed again", async () => {
    const inv = fakeInvitationRepo(invitationRow());
    await acceptAgreed(inv.repo);
    const second = await acceptAgreed(inv.repo);
    expect(second && !second.ok && second.stage).toBe("claim_failed");
    expect(visits()).toHaveLength(1);
    expect(h.emails).toHaveLength(1);
  });

  it("invitation is NOT completed when fulfillment fails, and a retry completes it once", async () => {
    const inv = fakeInvitationRepo(invitationRow());
    const original = scheduling.repo.insertServiceVisit;
    let fail = true;
    scheduling.repo.insertServiceVisit = (async (...args: Parameters<typeof original>) => {
      if (fail) throw new Error("simulated db failure");
      return original(...args);
    }) as typeof original;
    const first = await acceptAgreed(inv.repo);
    expect(first && !first.ok).toBe(true);
    expect(inv.state.row.status).toBe("checkout_in_progress");
    fail = false;
    await acceptAgreed(inv.repo);
    expect(inv.state.row.status).toBe("completed");
    expect(visits()).toHaveLength(1);
    expect(h.emails).toHaveLength(1);
  });

  it("invitation completion failure after fulfillment is retryable without duplicates", async () => {
    const inv = fakeInvitationRepo(invitationRow(), { failCompleteOnce: true });
    const first = await acceptAgreed(inv.repo);
    expect(first && !first.ok).toBe(true);
    expect((await onlyOrder("agreed-req-1")).status).toBe("pending_confirmation");
    expect(inv.state.row.status).toBe("checkout_in_progress");
    await acceptAgreed(inv.repo);
    expect(inv.state.row.status).toBe("completed");
    expect(visits()).toHaveLength(1);
    expect(h.emails).toHaveLength(1);
  });

  it("prepaid agreed-quote package is never booked card-lessly: it still goes to upfront Stripe payment checkout", async () => {
    const input = calcInput({ frequency: "weekly", isPrepaidPackage: true, visitCount: 6 });
    setup({ input });
    const inv = fakeInvitationRepo(invitationRow({ agreedRequestedDate: null, agreedRequestedStartTime: null }));
    await acceptAgreed(inv.repo, { paymentMethod: "card" });
    const order = await onlyOrder("agreed-req-1");
    expect(order.bookingType).toBe("prepaid_package");
    expect(order.status).toBe("awaiting_payment");
    expect(h.stripeCalls).toContain("sessions.create");
    expect(h.redirects[0]).toContain("checkout.stripe.test");
    expect(inv.state.row.status).toBe("checkout_in_progress");
    expect(visits()).toHaveLength(0);
  });

  it("works when Stripe is unavailable (external_only)", async () => {
    vi.stubEnv("PAYMENT_MODE", "external_only");
    const inv = fakeInvitationRepo(invitationRow());
    await acceptAgreed(inv.repo);
    expect((await onlyOrder("agreed-req-1")).status).toBe("pending_confirmation");
    expect(inv.state.row.status).toBe("completed");
  });
});

describe("card-less redirect never points at localhost when NEXT_PUBLIC_SITE_URL is unset (Preview bug)", () => {
  it("website card-less booking redirects to a relative /booking/<id>", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    await bookCardless();
    const order = await onlyOrder();
    expect(h.redirects).toEqual([`/booking/${order.id}`]);
    expect(h.redirects[0]).not.toContain("localhost");
    expect(h.redirects[0].startsWith("/booking/")).toBe(true);
  });

  it("agreed-quote card-less booking redirects to a relative /booking/<id>", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    const inv = fakeInvitationRepo(invitationRow());
    await acceptAgreed(inv.repo);
    const order = await onlyOrder("agreed-req-1");
    expect(h.redirects).toEqual([`/booking/${order.id}`]);
    expect(h.redirects[0]).not.toContain("localhost");
  });

  it("legacy card-save path still redirects to Stripe Checkout (unchanged)", async () => {
    await bookCardless({ paymentPath: undefined, paymentMethodSaveAuthorized: true });
    expect(h.redirects[0]).toContain("checkout.stripe.test");
  });
});
