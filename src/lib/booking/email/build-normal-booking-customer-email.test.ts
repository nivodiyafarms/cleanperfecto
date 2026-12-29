import { describe, expect, it } from "vitest";
import { buildNormalBookingCustomerEmail } from "./build-normal-booking-customer-email";
import { buildNormalBookingAdminEmail } from "./build-normal-booking-admin-email";
import type { BookingEmailDetails } from "./booking-email-details";
import type { BookingOrderRow } from "../types";

function fakeDetails(): BookingEmailDetails {
  const bookingOrder: BookingOrderRow = {
    id: "booking_1",
    customerId: "customer_1",
    quoteRequestId: "quote_1",
    clientRequestId: "req_1",
    bookingType: "normal",
    cleaningType: "standard",
    frequency: "weekly",
    visitCount: 1,
    status: "pending_confirmation",
    paymentAuthorizationAcceptedAt: new Date().toISOString(),
    pricingVersion: "test-version",
    pricingSnapshot: { input: {} as never, result: {} as never },
    calculatedTotal: 150,
    displayRangeLower: 150,
    displayRangeUpper: 165,
    prepaidPackageTotal: null,
    effectivePricePerVisit: null,
    hasStartingAtPricing: false,
    manualReviewReasons: [],
    selectedAddOnIds: [],
    serviceAddressLine1: "1 Test Ave",
    serviceAddressLine2: null,
    serviceCity: "Frisco",
    serviceState: "TX",
    serviceAddressIdentity: "75056|1 test ave|",
    requestedDate: "2026-10-01",
    requestedTimeWindow: "afternoon",
    requestedStartTime: "14:00",
    cancellationPolicyVersion: "2026-08-19",
    paymentAuthorizationTextSnapshot: "test payment authorization copy",
    consentVersionId: "version-1",
    cancellationPolicyTextSnapshot: "test cancellation policy snapshot",
  };

  return { bookingOrder, customerName: "Jamie Customer", customerEmail: "jamie@example.com", customerPhone: "+14695551234", cardOnFile: false };
}

describe("normal booking emails", () => {
  it("the customer email never claims the card was charged/paid", () => {
    const { text, html } = buildNormalBookingCustomerEmail(fakeDetails());
    expect(text.toLowerCase()).not.toMatch(/\bpaid\b|\bcharged\b(?! today)/);
    expect(html.toLowerCase()).not.toMatch(/\bpaid\b/);
    expect(text).toMatch(/not been charged/i);
  });

  it("the admin email states the payment status as pending confirmation, never paid", () => {
    const { text } = buildNormalBookingAdminEmail(fakeDetails());
    expect(text).toMatch(/Status: Awaiting confirmation/);
    expect(text.toLowerCase()).not.toContain("paid");
  });

  it("customer and admin emails include booked sofa quantity and charged snapshot amount", () => {
    const details = fakeDetails();
    details.bookingOrder.pricingSnapshot = {
      input: {} as never,
      result: {
        quantifiedAddOns: [
          { id: "sofa_cleaning", label: "Sofa / Couch Cleaning", quantity: 3, amount: 57 },
        ],
      } as never,
    };
    const customer = buildNormalBookingCustomerEmail(details);
    // Customer format: amount/qty under "Included in your price" (parentheses style)
    expect(customer.text).toContain("Included in your price:");
    expect(customer.text).toContain("Sofa / Couch Cleaning — 3 seats ($57.00)");
    expect(customer.text).toContain("All items listed above are already included in your total.");
    expect(customer.html).toContain("Sofa / Couch Cleaning — 3 seats ($57.00)");
    // Admin format unchanged: em-dash amount style
    const admin = buildNormalBookingAdminEmail(details);
    expect(admin.text).toContain("Sofa / Couch Cleaning — 3 seats — $57.00");
  });
});
