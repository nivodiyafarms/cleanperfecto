import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseBookingRepository } from "@/lib/booking/supabase-booking-repository";
import { getStripeClient } from "@/lib/booking/stripe/client";
import { resolveStripeCustomerId } from "@/lib/booking/stripe/customers";
import { resolveRequestOrigin } from "./request-origin";
import { canCreateStripeSetup } from "@/lib/config/payment-capabilities";
import { requireCustomer } from "@/lib/customer-portal/require-customer";

export const dynamic = "force-dynamic";

/**
 * Optional "Add a card for future payments" AFTER a card-less booking
 * request succeeded. Requires the signed-in customer who owns the booking
 * (requireCustomer redirects to login otherwise; a booking that belongs to
 * someone else is treated as not found). Creates a Stripe setup-mode
 * Checkout Session tagged `purpose = update_payment_method`, which the
 * webhook handles by saving the card only — it never looks up or changes
 * the booking, so abandoning or failing this flow cannot undo the booking.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ bookingOrderId: string }> }): Promise<Response> {
  const { bookingOrderId } = await context.params;
  const customer = await requireCustomer();
  const origin = resolveRequestOrigin(request.nextUrl?.origin);
  const bookingPageUrl = `${origin}/booking/${encodeURIComponent(bookingOrderId)}`;

  const repo = createSupabaseBookingRepository();
  const bookingOrder = await repo.findBookingOrderById(bookingOrderId);
  if (!bookingOrder || bookingOrder.customerId !== customer.customerId || bookingOrder.bookingType !== "normal") {
    return NextResponse.redirect(bookingPageUrl);
  }
  if (!canCreateStripeSetup()) {
    return NextResponse.redirect(bookingPageUrl);
  }

  try {
    const stripe = getStripeClient();
    const stripeCustomerId = await resolveStripeCustomerId(
      stripe,
      bookingOrder.customerId,
      {
        line1: bookingOrder.serviceAddressLine1,
        line2: bookingOrder.serviceAddressLine2,
        city: bookingOrder.serviceCity,
        state: bookingOrder.serviceState,
        zip: bookingOrder.pricingSnapshot.input.zip,
      },
      repo
    );
    const session = await stripe.checkout.sessions.create({
      mode: "setup",
      currency: "usd",
      payment_method_types: ["card"],
      customer: stripeCustomerId,
      success_url: bookingPageUrl,
      cancel_url: bookingPageUrl,
      metadata: { purpose: "update_payment_method", customer_id: bookingOrder.customerId },
    });
    if (!session.url) return NextResponse.redirect(bookingPageUrl);
    return NextResponse.redirect(session.url);
  } catch (error) {
    console.error(`[booking] optional add-card setup could not be started for booking_order ${bookingOrder.id}:`, error instanceof Error ? error.message : "unknown error");
    return NextResponse.redirect(bookingPageUrl);
  }
}
