import { createSupabaseBookingRepository } from "@/lib/booking/supabase-booking-repository";

/**
 * Admin-only display helper: whether the customer ACTUALLY has a saved card
 * on file right now (customers.stripe_default_payment_method_id), never
 * inferred from which booking option the customer used. Read-only.
 */
export async function customerHasCardOnFile(customerId: string): Promise<boolean> {
  const customer = await createSupabaseBookingRepository().getCustomerForStripe(customerId);
  return Boolean(customer?.stripeDefaultPaymentMethodId);
}
