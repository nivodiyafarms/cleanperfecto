import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { calculateEstimate } from "@/lib/pricing/calculate-estimate";
import type { CalculationInput, CalculationResult } from "@/lib/pricing/types";
import { createFakeSchedulingRepository } from "@/lib/scheduling/test-support/fake-scheduling-repository";
import { createFakeConsentRepository } from "@/lib/consent/test-support/fake-consent-repository";
import type { AgreedQuoteInvitationRepository } from "@/lib/instant-quote/agreed-quote-invitation-repository";
import { buildManualPricingSnapshot } from "@/lib/instant-quote/build-manual-pricing-snapshot";
import { createFakeBookingRepository } from "./test-support/fake-booking-repository";
import type { QuoteRequestForBookingRow } from "./types";

// Drives the real booking server actions and webhook handler against
// in-memory repositories and a fake Stripe that enforces idempotency keys.

const h = vi.hoisted(() => ({
  booking: null as unknown,
  scheduling: null as unknown,
  consent: null as unknown,
  invitation: null as unknown,
  stripe: null as unknown,
  newYearEndsAt: null as Date | null,
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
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
vi.mock("@/lib/customer-portal/require-customer", () => ({ requireCustomer: async () => ({ customerId: "customer-1" }) }));
vi.mock("./stripe/client", () => ({ getStripeClient: () => h.stripe }));
vi.mock("./email/send-normal-booking-confirmation-emails", () => ({ sendNormalBookingConfirmationEmails: async () => {} }));
vi.mock("./email/send-prepaid-package-success-emails", () => ({ sendPrepaidPackageSuccessEmails: async () => {} }));
vi.mock("@/lib/offers/first-cleaning-offer", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/offers/first-cleaning-offer")>();
  return {
    ...actual,
    isNewYearFirstCleaningOfferActive: (now: Date, endsAt?: Date | null) =>
      actual.isNewYearFirstCleaningOfferActive(now, endsAt ?? h.newYearEndsAt),
    getFirstCleaningOfferCheckoutPolicy: (type: string | null, options: { newYearEndsAt?: Date | null } = {}) =>
      actual.getFirstCleaningOfferCheckoutPolicy(type, { newYearEndsAt: options.newYearEndsAt ?? h.newYearEndsAt }),
  };
});

import { createNormalBookingCheckout } from "./create-normal-booking-checkout";
import { createPrepaidPackageCheckout } from "./create-prepaid-package-checkout";
import { createAgreedQuoteBookingCheckout } from "./create-agreed-quote-booking-checkout";
import { processStripeWebhookEvent } from "./webhook/process-stripe-webhook-event";
import { claimAndProcessStripeWebhookEvent } from "./webhook/claim-and-process-stripe-webhook-event";
import { CHECKOUT_EXPIRED_REFRESH_MESSAGE, OFFER_REFRESH_REQUIRED_MESSAGE } from "./resolve-quote-offer-as-of";
import { applyAchIncentive } from "./ach-incentive";
import { PAYMENT_REVIEW_CUSTOMER_MESSAGE, SETUP_REVIEW_CUSTOMER_MESSAGE } from "./payment-review";
import BookingStatusPage from "@/app/booking/[bookingOrderId]/page";
import QuoteBookingPage from "@/app/quote/[quoteId]/booking/page";
import { GET as addCard } from "@/app/booking/[bookingOrderId]/add-card/route";
import { createPaymentMethodSetupCheckoutSession } from "@/lib/payments/create-payment-method-setup";

type CreateParams = Stripe.Checkout.SessionCreateParams;
type FakeSession = Record<string, unknown> & { id: string; created: number; expires_at: number; status: string; url: string };

const DECEMBER = "2026-12-20T12:00:00-06:00";
const BEFORE_CUTOFF = "2026-12-31T23:59:50-06:00";
const AFTER_CUTOFF = "2027-01-01T00:00:05-06:00";
const JANUARY = "2027-01-15T12:00:00-06:00";
const unix = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
const at = (iso: string) => vi.setSystemTime(new Date(iso));

let booking: ReturnType<typeof createFakeBookingRepository>;
let sessions: Map<string, FakeSession>;
let createCalls: Array<{ params: CreateParams; key: string | undefined }>;
let onCustomerLookup: (() => void) | null;
let intentOverrides: Record<string, unknown>;
let setupOverrides: Record<string, unknown>;
let createError: Error | null;
const expire = vi.fn();

function fakeStripe(): Stripe {
  const byKey = new Map<string, { body: string; session: FakeSession }>();
  const sessionForIntent = (id: string) => sessions.get(id.replace(/^pi_/, ""))!;
  return {
    checkout: {
      sessions: {
        create: async (params: CreateParams, opts?: { idempotencyKey?: string }) => {
          const key = opts?.idempotencyKey;
          createCalls.push({ params, key });
          await Promise.resolve();
          if (createError) throw createError;
          const prior = key ? byKey.get(key) : undefined;
          if (prior) {
            if (prior.body !== JSON.stringify(params)) throw Object.assign(new Error("idempotency"), { type: "StripeIdempotencyError" });
            return { ...prior.session };
          }
          const created = Math.floor(Date.now() / 1000);
          const amount = params.line_items?.[0]?.price_data?.unit_amount ?? null;
          const id = `cs_${sessions.size + 1}`;
          const session: FakeSession = {
            id, url: `https://checkout.stripe.test/${id}`, status: "open", mode: params.mode,
            customer: params.customer, currency: "usd", metadata: params.metadata,
            payment_method_types: params.payment_method_types, payment_status: "unpaid",
            amount_subtotal: amount, amount_total: amount,
            total_details: amount === null ? null : { amount_tax: 0, amount_discount: 0, amount_shipping: 0 },
            created, expires_at: params.expires_at ?? created + 86400,
          };
          sessions.set(id, session);
          if (key) byKey.set(key, { body: JSON.stringify(params), session: { ...session } });
          return { ...session };
        },
        retrieve: async (id: string) => ({ ...sessions.get(id)! }),
        list: async () => ({ data: [...sessions.values()].map((s) => ({ ...s })) }),
        expire,
      },
    },
    customers: {
      create: async () => ({ id: "cus_1" }),
      update: async () => {
        onCustomerLookup?.();
        return {};
      },
    },
    setupIntents: { retrieve: async (id: string) => ({ id, status: "succeeded", payment_method: null, customer: "cus_1", ...setupOverrides }) },
    paymentIntents: {
      retrieve: async (id: string) => ({
        status: "succeeded", customer: "cus_1", currency: sessionForIntent(id).currency,
        amount_received: sessionForIntent(id).amount_total, payment_method: null, ...intentOverrides,
      }),
    },
  } as unknown as Stripe;
}

function calcInput(asOf: string, overrides: Partial<CalculationInput> = {}): CalculationInput {
  return {
    propertyKind: "home", cleaningType: "standard", condition: "light", sizeTier: "1br_1ba",
    rooms: { bedrooms: 1, fullBathrooms: 1, halfBathrooms: 0 }, zip: "75056", frequency: "one_time",
    isPrepaidPackage: false, visitCount: 1, addOnIds: [], firstCleaningEligible: true, asOf: new Date(asOf),
    ...overrides,
  };
}

function seed(input: CalculationInput, result: CalculationResult = calculateEstimate(input)) {
  const quote: QuoteRequestForBookingRow = {
    id: "quote-1", customerId: "customer-1", estimateType: "instant_range", cleaningType: "standard",
    pricingSnapshot: { input, result }, createdAt: input.asOf.toISOString(),
    emailNormalized: "cust@example.com", phoneNormalized: "+14695550000", serviceAddressIdentity: "75056|1 test ave|",
    serviceAddressLine1: "1 Test Ave", serviceAddressLine2: null, serviceCity: "Frisco", serviceState: "TX",
  };
  booking = createFakeBookingRepository({
    quotes: { "quote-1": quote, "quote-2": { ...quote, id: "quote-2" } },
    customers: { "customer-1": { id: "customer-1", name: "Jamie", email: "cust@example.com", phone: "+14695550000", stripeCustomerId: "cus_1", stripeDefaultPaymentMethodId: null, stripePaymentMethodBrand: null, stripePaymentMethodLast4: null } },
  });
  h.booking = booking.repo;
}

type Outcome = { url?: string; stage?: string; message?: string };
async function run(action: Promise<unknown>): Promise<Outcome> {
  try {
    return (await action) as Outcome;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("NEXT_REDIRECT:")) return { url: error.message.slice(14) };
    throw error;
  }
}

const consentFields = { consentAccepted: true, presentedConsentVersionId: "version-1" };
const bookNormal = (o: Record<string, unknown> = {}) =>
  run(createNormalBookingCheckout({ quoteId: "quote-1", clientRequestId: "req-1", frequency: "one_time", requestedDate: "2027-03-01", requestedStartTime: "10:00", addOnIds: [], paymentMethodSaveAuthorized: true, ...consentFields, ...o } as never));
const bookPrepaid = (o: Record<string, unknown> = {}) =>
  run(createPrepaidPackageCheckout({ quoteId: "quote-1", clientRequestId: "req-1", frequency: "weekly", paymentMethod: "card", revisedEstimateAccepted: true, ...consentFields, ...o } as never));
const order = () => [...booking.state.bookingOrdersById.values()][0];
const attempts = () => [...booking.state.paymentAttemptsById.values()];
const packages = () => [...booking.state.prepaidPackagesByBookingOrderId.values()];
const first = () => sessions.get("cs_1")!;

function completed(id = "cs_1", overrides: Record<string, unknown> = {}, type = "checkout.session.completed"): Stripe.Event {
  const s = sessions.get(id)!;
  Object.assign(s, { status: "complete" }, s.mode === "setup" ? { setup_intent: `seti_${id}` } : { payment_status: "paid", payment_intent: `pi_${id}` }, overrides);
  return { id: `evt_${id}_${type}`, type, livemode: false, created: Math.floor(Date.now() / 1000), data: { object: { ...s } } } as unknown as Stripe.Event;
}
const html = async (page: Promise<React.ReactElement>) => renderToStaticMarkup(await page).replace(/&#x27;/g, "'");
const statusPage = () => html(BookingStatusPage({ params: Promise.resolve({ bookingOrderId: order().id }) }));
const quotePage = () => html(QuoteBookingPage({ params: Promise.resolve({ quoteId: "quote-1" }), searchParams: Promise.resolve({}) }));
const deliver = (event: Stripe.Event) => processStripeWebhookEvent(h.stripe as Stripe, booking.repo, event);

/** Accepts consent up front, then releases two requests into checkout creation together. */
async function concurrently(a: () => Promise<Outcome>, b: () => Promise<Outcome>, gap = 0) {
  onCustomerLookup = () => { throw new Error("stop after consent"); };
  await a();
  let arrived = 0;
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  onCustomerLookup = null;
  const list = booking.repo.listPaymentAttemptsForBookingOrder;
  booking.repo.listPaymentAttemptsForBookingOrder = async (id) => {
    const snapshot = await list(id);
    const n = arrived++;
    if (arrived === 2) release();
    await gate;
    if (n === 1) {
      await new Promise((r) => setImmediate(r));
      vi.setSystemTime(Date.now() + gap);
    }
    return snapshot;
  };
  return Promise.all([a(), b()]);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(DECEMBER);
  vi.spyOn(console, "error").mockImplementation(() => {});
  sessions = new Map();
  createCalls = [];
  onCustomerLookup = null;
  intentOverrides = {};
  setupOverrides = {};
  createError = null;
  expire.mockClear();
  h.newYearEndsAt = null;
  h.stripe = fakeStripe();
  h.scheduling = createFakeSchedulingRepository().repo;
  h.consent = createFakeConsentRepository().repo;
  h.invitation = { markAgreedQuoteInvitationCompletedByBookingOrderId: async () => {} };
  seed(calcInput(DECEMBER));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each([["normal", bookNormal, "pending_confirmation"], ["prepaid", bookPrepaid, "payment_completed"]] as const)("%s checkout action", (_name, book, done) => {
  it.each([[DECEMBER, 20], [JANUARY, 15]])("opens a 31-minute session at %s for %i percent", async (when, percent) => {
    at(when);
    seed(calcInput(when));
    expect((await book()).url).toBe(first().url);
    expect(order().pricingSnapshot.input.lockedFirstCleaningOfferPercent).toBe(percent);
    expect(createCalls[0].params.expires_at).toBe(unix(when) + 1860);
    await deliver(completed());
    expect(order().status).toBe(done);
  });

  it("refuses a new checkout once the January offer is disabled", async () => {
    seed(calcInput(JANUARY));
    h.newYearEndsAt = new Date("2027-02-01T00:00:00-06:00");
    at("2027-02-02T00:00:00-06:00");
    expect(await book()).toEqual({ ok: false, stage: "offer_refresh_required", message: OFFER_REFRESH_REQUIRED_MESSAGE });
    expect(createCalls).toHaveLength(0);
  });

  it("refuses when the offer is disabled during the request", async () => {
    at(JANUARY);
    seed(calcInput(JANUARY));
    onCustomerLookup = () => { h.newYearEndsAt = new Date(JANUARY); };
    expect((await book()).stage).toBe("offer_refresh_required");
    expect(createCalls).toHaveLength(0);
  });

  it("computes expiry after slow lookups", async () => {
    onCustomerLookup = () => vi.setSystemTime(Date.now() + 180_000);
    await book();
    expect(createCalls[0].params.expires_at).toBe(unix(DECEMBER) + 180 + 1860);
  });

  it("refuses when the request crosses the December cutoff", async () => {
    at(BEFORE_CUTOFF);
    onCustomerLookup = () => at(AFTER_CUTOFF);
    expect((await book()).stage).toBe("offer_refresh_required");
    expect(createCalls).toHaveLength(0);
  });

  it("fulfills a session opened before midnight and completed after it", async () => {
    at(BEFORE_CUTOFF);
    await book();
    at(AFTER_CUTOFF);
    await deliver(completed());
    expect(order().status).toBe(done);
  });

  it("holds a completion whose session was created outside the window", async () => {
    await book();
    await deliver(completed("cs_1", { created: unix(AFTER_CUTOFF) }));
    expect(order().status).not.toBe(done);
    expect(attempts()[0].status).toBe("processing");
    expect((await book()).stage).toBe("failed");
    expect(sessions.size).toBe(1);
  });

  it("reuses the same session on retry without extending it", async () => {
    const a = await book();
    const expiry = first().expires_at;
    vi.setSystemTime(Date.now() + 600_000);
    expect(await book()).toEqual(a);
    expect(first().expires_at).toBe(expiry);
    expect(createCalls).toHaveLength(1);
  });

  it("opens a new attempt after expiry, or asks for a refresh once the offer ended", async () => {
    at("2026-12-31T23:00:00-06:00");
    await book();
    first().status = "expired";
    await deliver(completed("cs_1", { status: "expired", payment_status: "unpaid" }, "checkout.session.expired"));
    at("2026-12-31T23:59:00-06:00");
    onCustomerLookup = () => at(AFTER_CUTOFF);
    expect(await book()).toMatchObject({ stage: "offer_refresh_required", message: CHECKOUT_EXPIRED_REFRESH_MESSAGE });
    onCustomerLookup = null;
    at("2026-12-31T23:59:00-06:00");
    expect((await book()).url).toContain("cs_2");
    expect(createCalls[1].key).not.toBe(createCalls[0].key);
  });

  it.each([0, 2000])("creates one session for concurrent requests %ims apart", async (gap) => {
    const results = await concurrently(() => book(), () => book(), gap);
    for (const call of createCalls) expect(call).toEqual(createCalls[0]);
    expect(sessions.size).toBe(1);
    expect(attempts()).toHaveLength(1);
    expect(results.map((r) => r.url)).toEqual([first().url, first().url]);
  });

  it("recovers the original session when recording it failed", async () => {
    const insert = booking.repo.attachCheckoutSession;
    booking.repo.attachCheckoutSession = async () => { throw new Error("db down"); };
    expect((await book()).stage).toBe("failed");
    const expiry = first().expires_at;
    expect(attempts()[0].reservation?.params.expires_at).toBe(expiry);
    booking.repo.attachCheckoutSession = insert;
    vi.setSystemTime(Date.now() + 30_000);
    expect((await book()).url).toBe(first().url);
    expect(sessions.size).toBe(1);
    expect(first().expires_at).toBe(expiry);
    expect(createCalls[1]).toEqual(createCalls[0]);
    expect(attempts()[0].stripeCheckoutSessionId).toBe("cs_1");
  });

  it("adopts the original session on a late retry without replaying a stale expiry", async () => {
    const attach = booking.repo.attachCheckoutSession;
    booking.repo.attachCheckoutSession = async () => { throw new Error("db down"); };
    await book();
    booking.repo.attachCheckoutSession = attach;
    vi.setSystemTime(Date.now() + 600_000);
    expect((await book()).url).toBe(first().url);
    expect(createCalls).toHaveLength(1);
  });

  it("releases an abandoned reservation only after in-flight requests are over", async () => {
    createError = Object.assign(new Error("network"), { type: "StripeConnectionError" });
    await book();
    createError = null;
    vi.setSystemTime(Date.now() + 120_000);
    expect((await book()).stage).toBe("failed");
    vi.setSystemTime(Date.now() + 300_000);
    expect((await book()).url).toBe(first().url);
    expect(attempts().map((a) => a.status)).toEqual(["canceled", "created"]);
  });

  it("releases the reservation when Stripe definitively rejects it", async () => {
    createError = Object.assign(new Error("bad"), { type: "StripeInvalidRequestError", statusCode: 400 });
    await book();
    expect(attempts()[0].status).toBe("canceled");
    createError = null;
    expect((await book()).url).toBe(first().url);
  });

  it("cancels the reservation when the cutoff passes while reserving", async () => {
    at(BEFORE_CUTOFF);
    const reserve = booking.repo.reservePaymentAttempt;
    booking.repo.reservePaymentAttempt = async (row) => { at(AFTER_CUTOFF); return reserve(row); };
    expect((await book()).stage).toBe("offer_refresh_required");
    expect(createCalls).toHaveLength(0);
    expect(attempts()[0].status).toBe("canceled");
  });

  it("resumes an authorized session after the cutoff without extending it", async () => {
    at(BEFORE_CUTOFF);
    await book();
    const expiry = first().expires_at;
    at(AFTER_CUTOFF);
    expect((await book()).url).toBe(first().url);
    expect(await quotePage()).toContain(first().url);
    expect((await book({ clientRequestId: "req-new" })).stage).toBe("offer_refresh_required");
    expect(first().expires_at).toBe(expiry);
    vi.setSystemTime((expiry + 1) * 1000);
    expect((await book()).stage).toBe("offer_refresh_required");
    expect(await quotePage()).not.toContain(first().url);
    expect(createCalls).toHaveLength(1);
  });

  it("fulfills a webhook delivered days later", async () => {
    await book();
    const event = completed();
    at("2026-12-23T12:00:00-06:00");
    await deliver(event);
    expect(order().status).toBe(done);
  });

  it("links a reserved attempt when a webhook arrives before its session id is saved", async () => {
    const attach = booking.repo.attachCheckoutSession;
    booking.repo.attachCheckoutSession = async () => { throw new Error("db down"); };
    await book();
    booking.repo.attachCheckoutSession = attach;
    await deliver(completed("cs_1", { status: "expired", payment_status: "unpaid" }, "checkout.session.expired"));
    expect(attempts()[0]).toMatchObject({ stripeCheckoutSessionId: "cs_1", status: "expired" });
  });

  it("shows review copy and blocks retries from a refreshed page", async () => {
    await book();
    expect(await statusPage()).toContain("Please wait about 10 seconds");
    await deliver(completed("cs_1", { customer: "cus_other" }));
    const message = _name === "prepaid" ? PAYMENT_REVIEW_CUSTOMER_MESSAGE : SETUP_REVIEW_CUSTOMER_MESSAGE;
    const page = await statusPage();
    expect(page).toContain(message);
    expect(page).not.toContain("Please wait");
    expect(await quotePage()).toContain(message);
    expect(await book({ clientRequestId: "refreshed" })).toMatchObject({ stage: "failed", message });
    expect(await bookNormal({ clientRequestId: "cardless", paymentPath: "pay_after_service" })).toMatchObject({ stage: "failed", message });
    at(JANUARY);
    expect(await book({ clientRequestId: "later" })).toMatchObject({ stage: "failed", message });
    expect(booking.state.bookingOrdersById.size).toBe(1);
    expect(createCalls).toHaveLength(1);
  });

  it.each(["same request", "refreshed"])("allows a new checkout after the review is released (%s)", async (clientRequestId) => {
    await book();
    await deliver(completed("cs_1", { customer: "cus_other" }));
    const paid = _name === "prepaid";
    await booking.repo.resolvePaymentAttemptReview({
      paymentAttemptId: attempts()[0].id, resolutionType: paid ? "payment_refunded" : "setup_discarded", reason: "Released", resolvedByAdminUserId: "admin-1",
      stripePaymentIntentId: paid ? "pi_cs_1" : null, stripeRefundId: paid ? "re_1" : null, stripeSetupIntentId: null, stripeStatus: paid ? "succeeded" : null,
      verifiedAmount: paid ? attempts()[0].amount : null, verifiedSubtotal: null, verifiedTax: null, verifiedCurrency: paid ? "usd" : null,
    });
    expect(await statusPage()).toContain(paid ? "Your payment was refunded" : "This checkout was closed");
    expect(await quotePage()).not.toContain(paid ? PAYMENT_REVIEW_CUSTOMER_MESSAGE : SETUP_REVIEW_CUSTOMER_MESSAGE);
    expect((await book(clientRequestId === "refreshed" ? { clientRequestId } : {})).url).toContain("cs_2");
    await deliver(completed("cs_2"));
    expect([...booking.state.bookingOrdersById.values()].some((o) => o.status === done)).toBe(true);
  });

  it("does not block a later booking from another quote", async () => {
    await book();
    await deliver(completed());
    expect((await book({ quoteId: "quote-2", clientRequestId: "req-2" })).url).toContain("cs_2");
  });

  it("never opens another session after completion", async () => {
    await book();
    const event = completed();
    expect((await book()).stage).toBe("failed");
    await deliver(event);
    expect((await book()).stage).toBe("failed");
    expect(createCalls).toHaveLength(1);
  });

  it("does not reuse or expire an overlong legacy session", async () => {
    await book();
    first().expires_at = first().created + 86400;
    expect((await book()).stage).toBe("failed");
    expect(expire).not.toHaveBeenCalled();
    expect(createCalls).toHaveLength(1);
  });

  it.each([["2026-08-15T12:00:00-05:00", 30], ["2026-11-15T12:00:00-06:00", 25]])("honors a historical %s quote", async (when, percent) => {
    at(JANUARY);
    seed(calcInput(when));
    await book();
    expect(order().pricingSnapshot.input.lockedFirstCleaningOfferPercent).toBe(percent);
    expect(createCalls[0].params.expires_at).toBeUndefined();
    await deliver(completed());
    expect(order().status).toBe(done);
  });

  it("holds settlement for an offer missing from the shared configuration", async () => {
    await book();
    order().pricingSnapshot.input.lockedFirstCleaningOfferPercent = 12;
    await deliver(completed());
    expect(order().status).not.toBe(done);
    expect(attempts()[0].status).toBe("processing");
  });
});

describe("prepaid payment validation", () => {
  const cents = () => Math.round(order().prepaidPackageTotal! * 100);

  it.each<[string, (c: number) => Record<string, unknown>]>([
    ["missing subtotal", () => ({ amount_subtotal: null })],
    ["missing total", () => ({ amount_total: null })],
    ["underpayment", (c) => ({ amount_subtotal: c - 10000, amount_total: c - 10000 })],
    ["one cent short", (c) => ({ amount_subtotal: c - 1, amount_total: c - 1 })],
    ["total below subtotal", (c) => ({ amount_total: c - 100, total_details: null })],
    ["unexplained total", (c) => ({ amount_total: c + 100 })],
    ["Stripe discount", (c) => ({ amount_total: c - 500, total_details: { amount_tax: 0, amount_discount: 500 } })],
    ["currency", () => ({ currency: "eur" })],
    ["missing currency", () => ({ currency: null })],
    ["other customer", () => ({ customer: "cus_other" })],
    ["missing customer", () => ({ customer: null })],
    ["missing tax details", () => ({ total_details: null })],
    ["missing discount", () => ({ total_details: { amount_tax: 0 } })],
    ["missing payment intent", () => ({ payment_intent: null })],
  ])("holds %s", async (_label, overrides) => {
    await bookPrepaid();
    await deliver(completed("cs_1", overrides(cents())));
    expect(packages()).toHaveLength(0);
    expect(order().status).toBe("awaiting_payment");
    expect(attempts()[0].status).toBe("processing");
    expect(attempts()[0].review?.reasonCode).toBeTruthy();
    expect((await bookPrepaid()).stage).toBe("failed");
    expect(sessions.size).toBe(1);
  });

  it("holds a PaymentIntent that received less than the session total", async () => {
    await bookPrepaid();
    intentOverrides = { amount_received: cents() - 100 };
    await deliver(completed());
    expect(packages()).toHaveLength(0);
    expect(attempts()[0].stripePaymentIntentId).toBe("pi_cs_1");
  });

  it("durably records the received payment and never reclassifies or fulfills it", async () => {
    await bookPrepaid();
    const c = cents();
    await deliver(completed("cs_1", { amount_subtotal: c - 1000, amount_total: c - 500, total_details: { amount_tax: 500, amount_discount: 0, amount_shipping: 0 } }));
    const held = attempts()[0];
    const iso = new Date(DECEMBER).toISOString();
    expect(held).toMatchObject({ status: "processing", stripePaymentIntentId: "pi_cs_1", review: {
      reasonCode: "amount_mismatch", requiredAt: iso, receivedAt: iso, receivedAmount: (c - 500) / 100,
      receivedSubtotal: (c - 1000) / 100, receivedTax: 5, receivedCurrency: "usd", receivedStripeCustomerId: "cus_1",
    } });
    await deliver(completed("cs_1", {}, "checkout.session.async_payment_failed"));
    await deliver(completed("cs_1", {}, "checkout.session.expired"));
    await deliver(completed("cs_1", { amount_subtotal: c, amount_total: c, total_details: { amount_tax: 0, amount_discount: 0 } }));
    expect(attempts()[0]).toEqual(held);
    expect(packages()).toHaveLength(0);
  });

  it("retries the webhook when saving the review fails", async () => {
    await bookPrepaid();
    const event = completed("cs_1", { currency: "eur" });
    const hold = booking.repo.holdPaymentAttemptForReview;
    booking.repo.holdPaymentAttemptForReview = async () => { throw new Error("db timeout"); };
    expect((await claimAndProcessStripeWebhookEvent(h.stripe as Stripe, booking.repo, event)).outcome).toBe("failed");
    booking.repo.holdPaymentAttemptForReview = hold;
    expect((await claimAndProcessStripeWebhookEvent(h.stripe as Stripe, booking.repo, event)).outcome).toBe("processed");
    expect(attempts()[0].review?.reasonCode).toBe("currency_mismatch");
  });

  it("holds an ACH attempt whose savings do not match", async () => {
    await bookPrepaid({ paymentMethod: "us_bank_account" });
    attempts()[0].achSavingsAmount = 50;
    await deliver(completed());
    expect(attempts()[0].review?.reasonCode).toBe("authorization_mismatch");
  });

  it("holds a settlement on a released attempt when another attempt is live", async () => {
    await bookPrepaid();
    await booking.repo.updatePaymentAttemptBySessionId("cs_1", { status: "expired" });
    await bookPrepaid();
    await deliver(completed("cs_1"));
    expect(attempts()[0].review?.reasonCode).toBe("duplicate_settlement");
    expect(packages()).toHaveLength(0);
  });

  it.each([[{ customer: null }, "customer_mismatch"], [{ customer: "cus_other" }, "customer_mismatch"], [{ id: "seti_other" }, "booking_mismatch"]])("holds a setup with %o", async (overrides, code) => {
    await bookNormal();
    setupOverrides = overrides;
    await deliver(completed());
    expect(order().status).toBe("awaiting_payment_method");
    expect(attempts()[0]).toMatchObject({ stripeSetupIntentId: "seti_cs_1", review: { reasonCode: code, receivedAmount: null } });
  });

  it("holds a session whose attempt belongs to another booking", async () => {
    await bookPrepaid();
    await bookPrepaid({ clientRequestId: "req-2" });
    const other = [...booking.state.bookingOrdersById.values()][1];
    await deliver(completed("cs_1", { metadata: { booking_order_id: other.id } }));
    expect(packages()).toHaveLength(0);
  });

  it("accepts tax on top of the unchanged ACH-discounted amount after delayed settlement", async () => {
    at(BEFORE_CUTOFF);
    await bookPrepaid({ paymentMethod: "us_bank_account" });
    const total = order().prepaidPackageTotal!;
    const expected = calculateEstimate({ ...calcInput(DECEMBER), frequency: "weekly", isPrepaidPackage: true, visitCount: 6 });
    expect(total).toBe(expected.prepaidPackageTotal);
    const ach = Math.round(applyAchIncentive(total).achSubtotal * 100);
    expect(first().amount_subtotal).toBe(ach);

    const pending = completed("cs_1", { payment_status: "unpaid", amount_total: ach + 4000, total_details: { amount_tax: 4000, amount_discount: 0 } });
    await deliver(pending);
    expect(packages()).toHaveLength(0);
    expect(attempts()[0].status).toBe("processing");

    at("2027-01-06T10:00:00-06:00");
    const settled = completed("cs_1", {}, "checkout.session.async_payment_succeeded");
    await deliver(settled);
    await deliver(settled);
    await deliver(pending);
    expect(packages()).toHaveLength(1);
    expect(packages()[0]).toMatchObject({ packageTotalPaid: total, taxAmount: 40 });
    expect(attempts()[0].status).toBe("completed");
  });

  it("keeps transient database failures retryable and deduplicates redelivery", async () => {
    await bookPrepaid();
    const event = completed();
    const claim = () => claimAndProcessStripeWebhookEvent(h.stripe as Stripe, booking.repo, event);
    const find = booking.repo.findPaymentAttemptBySessionId;
    booking.repo.findPaymentAttemptBySessionId = async () => { throw new Error("db timeout"); };
    expect((await claim()).outcome).toBe("failed");
    expect(attempts()[0].status).toBe("created");
    booking.repo.findPaymentAttemptBySessionId = find;
    expect((await claim()).outcome).toBe("processed");
    expect((await claim()).outcome).toBe("skipped");
    expect(packages()).toHaveLength(1);
  });

  it("blocks replacement while processing or when the open amount differs", async () => {
    await bookPrepaid();
    expect((await bookPrepaid({ paymentMethod: "us_bank_account" })).stage).toBe("failed");
    first().amount_subtotal = cents() - 500;
    expect((await bookPrepaid()).stage).toBe("failed");
    await booking.repo.updatePaymentAttemptBySessionId("cs_1", { status: "processing" });
    expect((await bookPrepaid()).stage).toBe("failed");
    expect(createCalls).toHaveLength(1);
    expect(expire).not.toHaveBeenCalled();
  });

  it("creates one session when card and ACH are requested concurrently", async () => {
    const results = await concurrently(() => bookPrepaid(), () => bookPrepaid({ paymentMethod: "us_bank_account" }));
    expect(createCalls).toHaveLength(1);
    expect(sessions.size).toBe(1);
    expect(attempts()).toHaveLength(1);
    expect(results.filter((r) => r.url)).toHaveLength(1);
  });

  it("requires acceptance of the package price", async () => {
    expect((await bookPrepaid({ revisedEstimateAccepted: false })).stage).toBe("revised_estimate_acceptance_required");
    expect(createCalls).toHaveLength(0);
  });
});

describe("unaffected paths", () => {
  it("books cardlessly during an active offer without Stripe", async () => {
    const result = await bookNormal({ paymentPath: "pay_after_service", paymentMethodSaveAuthorized: false });
    expect(result.url).toBe(`/booking/${order().id}`);
    expect(order().status).toBe("pending_confirmation");
    expect(createCalls).toHaveLength(0);
  });

  it("requires acceptance before charging a revised price", async () => {
    expect((await bookNormal({ frequency: "weekly" })).stage).toBe("revised_estimate_acceptance_required");
    expect(createCalls).toHaveLength(0);
  });

  it.each([
    ["normal", {}, {}, "pending_confirmation"],
    ["prepaid card", { frequency: "weekly", isPrepaidPackage: true, visitCount: 6 }, { paymentMethod: "card" }, "payment_completed"],
    ["prepaid ACH", { frequency: "weekly", isPrepaidPackage: true, visitCount: 6 }, { paymentMethod: "us_bank_account" }, "payment_completed"],
  ] as const)("excludes a %s agreed quote from promotional expiry", async (_l, input, extra, done) => {
    const calc = calcInput(DECEMBER, input as Partial<CalculationInput>);
    const manual = buildManualPricingSnapshot({ calculationInput: calc, agreedTotal: 900, scopeAddOnIds: [], asOf: calc.asOf });
    // Even a snapshot carrying a December percent stays excluded.
    seed(calc, { ...manual, activeFirstCleaningOfferPercent: 20 });
    at(JANUARY);
    const row = { id: "inv-1", quoteRequestId: "quote-1", customerId: "customer-1", status: "checkout_in_progress", clientRequestId: "agreed-1", agreedRequestedDate: "2027-03-01", agreedRequestedStartTime: "11:00" };
    const repo = {
      claimAgreedQuoteInvitationCheckout: async () => row,
      linkAgreedQuoteInvitationBookingOrder: async () => row,
      markAgreedQuoteInvitationCompletedByBookingOrderId: async () => {},
    } as unknown as AgreedQuoteInvitationRepository;
    await run(createAgreedQuoteBookingCheckout(repo, { invitationId: "inv-1", customerId: "customer-1", ...consentFields, ...extra }));
    expect(createCalls[0].params.expires_at).toBeUndefined();
    await deliver(completed());
    expect(order().status).toBe(done);
  });

  it("excludes optional card saving after a promotional cardless booking", async () => {
    await bookNormal({ paymentPath: "pay_after_service", paymentMethodSaveAuthorized: false });
    const response = await addCard(new NextRequest(`https://example.test/booking/${order().id}/add-card`), { params: Promise.resolve({ bookingOrderId: order().id }) });
    expect(response.headers.get("location")).toBe(first().url);
    expect(createCalls[0].params.expires_at).toBeUndefined();
    at(JANUARY);
    await deliver(completed());
    expect(attempts()).toHaveLength(0);
    expect(order().status).toBe("pending_confirmation");
  });

  it("leaves portal card updates without promotional expiry", async () => {
    await createPaymentMethodSetupCheckoutSession(h.stripe as Stripe, booking.repo, "customer-1", { serviceAddressLine1: "1 Test Ave", serviceAddressLine2: null, serviceCity: "Frisco", serviceState: "TX" }, "75056");
    expect(createCalls[0].params.expires_at).toBeUndefined();
    await expect(deliver(completed())).resolves.toBeUndefined();
  });
});
