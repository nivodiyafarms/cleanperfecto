import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { customerReviewMessage, hasUnresolvedReview } from "@/lib/booking/payment-review";
import { createSupabaseBookingRepository } from "@/lib/booking/supabase-booking-repository";
import { canCreateStripeSetup } from "@/lib/config/payment-capabilities";
import { isPayAfterServiceBooking } from "@/lib/booking/cancellation-policy";
import { NORMAL_FREQUENCY_LABELS, PREPAID_FREQUENCY_LABELS } from "@/lib/booking/labels";
import type { PrepaidFrequency } from "@/lib/booking/types";
import { formatSavedFirstCleaningDiscountLine } from "@/lib/offers/first-cleaning-offer";
import { SITE_CONTACT } from "@/lib/site-contact";
import GlassPanel from "@/components/ui/GlassPanel";

export const metadata: Metadata = {
  title: "Booking Status — CleanPerfecto",
};

interface BookingStatusPageProps {
  params: Promise<{ bookingOrderId: string }>;
}

function formatMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export default async function BookingStatusPage({ params }: BookingStatusPageProps) {
  const { bookingOrderId } = await params;
  const repo = createSupabaseBookingRepository();
  const bookingOrder = await repo.findBookingOrderById(bookingOrderId);

  if (!bookingOrder) {
    notFound();
  }

  // This page never trusts a Stripe session_id query param as proof of
  // anything — it only ever reflects the current, webhook-verified
  // booking_orders.status read fresh from the database. See
  // src/lib/booking/webhook/process-stripe-webhook-event.ts for the only
  // place that status actually changes.
  const isNormal = bookingOrder.bookingType === "normal";

  let heading: string;
  let body: string;

  const awaitingSettlement = bookingOrder.status !== "pending_confirmation" && bookingOrder.status !== "payment_completed" && bookingOrder.status !== "confirmed";
  const attempts = awaitingSettlement ? await repo.listPaymentAttemptsForBookingOrder(bookingOrder.id) : [];
  const held = attempts.find(hasUnresolvedReview);
  const released = attempts.some((attempt) => attempt.status === "created" || attempt.status === "processing" || attempt.status === "completed")
    ? undefined
    : attempts.findLast((attempt) => attempt.review?.resolvedAt && attempt.status === "canceled");

  if (held) {
    heading = held.mode === "payment" ? "Payment under review" : "Booking under review";
    body = customerReviewMessage(held.mode);
  } else if (released) {
    heading = released.mode === "payment" ? "Your payment was refunded" : "This checkout was closed";
    body =
      released.mode === "payment"
        ? "We reviewed this booking and refunded your payment in full. This booking was not completed. You can start a new booking."
        : "We reviewed this booking and closed this checkout. Your card has not been charged. You can start a new booking.";
  } else if (isNormal) {
    if (bookingOrder.status === "pending_confirmation" && isPayAfterServiceBooking(bookingOrder.paymentAuthorizationTextSnapshot)) {
      heading = "We've received your booking request!";
      body = `No payment is required today. We'll confirm your appointment and send your final total after your cleaning. CleanPerfecto will confirm availability for your requested ${NORMAL_FREQUENCY_LABELS[bookingOrder.frequency]} cleaning.`;
    } else if (bookingOrder.status === "pending_confirmation") {
      heading = "Booking request received";
      body = `Your payment method has been securely saved. Your card has not been charged. CleanPerfecto will confirm availability for your requested ${NORMAL_FREQUENCY_LABELS[bookingOrder.frequency]} cleaning.`;
    } else {
      heading = "Finalizing your booking…";
      body = "Please wait about 10 seconds while we finalize your booking. If this page does not update automatically, refresh it once.";
    }
  } else {
    if (bookingOrder.status === "payment_completed") {
      const total = bookingOrder.prepaidPackageTotal !== null ? formatMoney(bookingOrder.prepaidPackageTotal) : null;
      const perCleaning = bookingOrder.effectivePricePerVisit !== null ? formatMoney(bookingOrder.effectivePricePerVisit) : null;
      heading = "Package purchased";
      body = `Thank you! Your ${PREPAID_FREQUENCY_LABELS[bookingOrder.frequency as PrepaidFrequency]} 6-cleaning package (6 visits)${
        total ? `, ${total} total, ${perCleaning} per cleaning,` : ""
      } has been purchased. Your cleaning dates have not been scheduled yet — our team will follow up to arrange them.`;
    } else {
      // Not yet activated — distinguish a card payment's brief in-flight
      // moment from an ACH payment, which is a Stripe "delayed
      // notification" method that can take multiple business days to
      // settle (see process-stripe-webhook-event.ts). The package only
      // becomes active once the webhook verifies a successful payment —
      // an unconfirmed ACH submission is never called "purchased".
      const activeAttempt = attempts.findLast((attempt) => attempt.status === "created" || attempt.status === "processing");
      if (activeAttempt?.paymentMethodType === "us_bank_account") {
        const total = bookingOrder.prepaidPackageTotal !== null ? formatMoney(bookingOrder.prepaidPackageTotal) : null;
        const perCleaning = bookingOrder.effectivePricePerVisit !== null ? formatMoney(bookingOrder.effectivePricePerVisit) : null;
        heading = "Payment processing";
        body = `Your ${PREPAID_FREQUENCY_LABELS[bookingOrder.frequency as PrepaidFrequency]} 6-cleaning package${
          total ? ` (${total} total, ${perCleaning} per cleaning)` : ""
        } — your bank payment has been submitted. Your package will activate once the payment is confirmed, which can take a few business days. Cleaning dates can be arranged after activation.`;
      } else {
        heading = "Finalizing your payment…";
        body = "Please wait about 10 seconds while we finalize your booking. If this page does not update automatically, refresh it once.";
      }
    }
  }

  // Optional, and only AFTER the booking request succeeded: abandoning this
  // Stripe card-setup flow can never prevent or undo the booking. Shown only
  // for a confirmed-received card-less booking, only when Stripe setup is
  // available, and only when the customer has no saved card already.
  let showAddCardLink = false;
  if (
    isNormal &&
    bookingOrder.status === "pending_confirmation" &&
    isPayAfterServiceBooking(bookingOrder.paymentAuthorizationTextSnapshot) &&
    canCreateStripeSetup()
  ) {
    const customer = await repo.getCustomerForStripe(bookingOrder.customerId);
    showAddCardLink = !customer?.stripeDefaultPaymentMethodId;
  }

  const snapshotResult = bookingOrder.pricingSnapshot?.result;
  const savedOfferLine =
    snapshotResult?.discountProgram === "first_cleaning" &&
    typeof snapshotResult.activeFirstCleaningOfferPercent === "number" &&
    typeof snapshotResult.firstCleaningDiscount === "number"
      ? formatSavedFirstCleaningDiscountLine(
          snapshotResult.activeFirstCleaningOfferPercent,
          snapshotResult.firstCleaningDiscount
        )
      : null;

  return (
    <div className="mx-auto max-w-2xl px-6 py-16 sm:py-20 lg:px-8">
      <GlassPanel className="p-8 text-center">
        <p className="text-sm font-medium text-muted">CleanPerfecto</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">{heading}</h1>
        <p className="mt-4 text-muted">{body}</p>
        {savedOfferLine && <p className="mt-3 text-sm text-muted">{savedOfferLine}</p>}
        {showAddCardLink && (
          <p className="mt-6 text-sm">
            <Link
              href={`/booking/${bookingOrder.id}/add-card`}
              className="font-medium text-secondary underline underline-offset-2"
            >
              Add a card for future payments
            </Link>
            <span className="mt-1 block text-xs text-muted">Optional. You can also pay by secure payment link, cash, or Zelle after your cleaning.</span>
          </p>
        )}
        <p className="mt-6 text-sm text-muted">
          Questions? Contact CleanPerfecto at{" "}
          <a href={SITE_CONTACT.phoneHref} className="font-medium text-secondary underline underline-offset-2">
            {SITE_CONTACT.phoneDisplay}
          </a>
          .
        </p>
      </GlassPanel>
    </div>
  );
}
