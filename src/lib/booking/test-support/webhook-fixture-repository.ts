import { createFakeBookingRepository as base } from "./fake-booking-repository";

/** Fake repository whose fixture customers are linked to Stripe customer cus_1. */
export function createFakeBookingRepository(seed?: Parameters<typeof base>[0]) {
  const customer = (id: string) => ({ id, name: "Fixture", email: null, phone: null, stripeCustomerId: "cus_1", stripeDefaultPaymentMethodId: null, stripePaymentMethodBrand: null, stripePaymentMethodLast4: null });
  return base(seed ?? { customers: { customer_1: customer("customer_1"), "customer-1": customer("customer-1") } });
}
