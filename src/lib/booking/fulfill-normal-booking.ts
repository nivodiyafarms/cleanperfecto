import { bootstrapRecurringVisitPlansFromDirectVisit } from "@/lib/scheduling/bootstrap-recurring-visit-plans-from-direct-visit";
import { createRequestedVisitFromBooking } from "@/lib/scheduling/create-requested-visit-from-booking";
import type { SchedulingRepository } from "@/lib/scheduling/repository";
import type { RecurringCadence } from "@/lib/scheduling/types";
import { enqueueConsentRequest } from "@/lib/consent/enqueue-consent-request";
import type { ConsentRepository } from "@/lib/consent/consent-repository";
import type { AgreedQuoteInvitationRepository } from "@/lib/instant-quote/agreed-quote-invitation-repository";
import { sendNormalBookingConfirmationEmails } from "./email/send-normal-booking-confirmation-emails";
import type { BookingRepository } from "./repository";

export interface FulfillNormalBookingDeps {
  repo: BookingRepository;
  schedulingRepo?: SchedulingRepository;
  consentRepo?: ConsentRepository;
  agreedQuoteInvitationRepo?: AgreedQuoteInvitationRepository;
}

export interface FulfillNormalBookingResult {
  /** True only for the ONE call that moved the booking to pending_confirmation — the call that sends the confirmation emails. */
  transitioned: boolean;
  /** The booking's status after this call (null when the booking does not exist or is not a normal booking). */
  status: string | null;
}

/**
 * Shared fulfillment for a NORMAL (Pay Per Cleaning) booking, used by BOTH
 * the Stripe setup webhook (card saved at booking) and the card-less
 * "Book now. Pay after your cleaning." path. Extracted verbatim from
 * handleSetupSessionCompleted so the two paths can never drift.
 *
 * Order (unchanged from the webhook):
 *   1. create the initial 'requested' service visit (idempotent: the
 *      application-level lookup plus the one-direct-visit-per-booking-order
 *      unique index) and, for a recurring frequency, the recurring schedule
 *      and its planned slots. Never auto-confirms an appointment.
 *   2. compare-and-set the booking from `fromStatus` (or, for the card-less
 *      path, from 'draft' when the booking was never sent to Stripe) to
 *      'pending_confirmation'. Exactly one caller can win this transition.
 *   3. only for the winning transition: send the customer + owner emails
 *      and enqueue the separate Service Consent signature request. Both are
 *      best-effort — a failure never invalidates the booking.
 *   4. mark a linked agreed-quote invitation completed — only after the
 *      booking itself is fulfilled, run on EVERY delivery that gets here,
 *      never gated on the transition, and NOT swallowed: a failure
 *      propagates so the caller's retry machinery re-runs it (emails are
 *      not repeated, because the transition was already won). Its own
 *      WHERE status = 'checkout_in_progress' makes repeats a no-op.
 *
 * A booking that is not 'normal' is never touched here (prepaid packages
 * are fulfilled only by the verified-payment path).
 */
export async function fulfillNormalBooking(
  deps: FulfillNormalBookingDeps,
  bookingOrderId: string,
  options: { fromStatuses: readonly ("awaiting_payment_method" | "draft")[] }
): Promise<FulfillNormalBookingResult> {
  const { repo, schedulingRepo, consentRepo, agreedQuoteInvitationRepo } = deps;

  let customerId: string | null = null;
  let directVisitId: string | null = null;

  if (schedulingRepo) {
    const bookingOrder = await repo.findBookingOrderById(bookingOrderId);
    if (!bookingOrder || bookingOrder.bookingType !== "normal") {
      return { transitioned: false, status: bookingOrder?.status ?? null };
    }
    if (bookingOrder.requestedDate && bookingOrder.requestedStartTime) {
      customerId = bookingOrder.customerId;
      const { visitId, recurringScheduleId } = await createRequestedVisitFromBooking(schedulingRepo, {
        bookingOrderId: bookingOrder.id,
        customerId: bookingOrder.customerId,
        quoteRequestId: bookingOrder.quoteRequestId,
        cleaningType: bookingOrder.cleaningType,
        frequency: bookingOrder.frequency,
        requestedDate: bookingOrder.requestedDate,
        requestedStartTime: bookingOrder.requestedStartTime,
        serviceAddressLine1: bookingOrder.serviceAddressLine1,
        serviceAddressLine2: bookingOrder.serviceAddressLine2,
        serviceCity: bookingOrder.serviceCity,
        serviceState: bookingOrder.serviceState,
        serviceAddressIdentity: bookingOrder.serviceAddressIdentity,
      });
      directVisitId = visitId;

      if (recurringScheduleId) {
        await bootstrapRecurringVisitPlansFromDirectVisit(schedulingRepo, {
          recurringScheduleId,
          customerId: bookingOrder.customerId,
          cadence: bookingOrder.frequency as RecurringCadence,
          firstDate: bookingOrder.requestedDate,
          firstStartTime: bookingOrder.requestedStartTime,
          directServiceVisitId: visitId,
        });
      }
    }
  }

  let changed = false;
  for (const fromStatus of options.fromStatuses) {
    if (await repo.updateBookingOrderStatus(bookingOrderId, fromStatus, "pending_confirmation")) {
      changed = true;
      break;
    }
  }

  if (changed) {
    await sendNormalBookingConfirmationEmails(repo, bookingOrderId).catch(() => {});

    if (schedulingRepo && consentRepo && customerId) {
      await enqueueConsentRequest(consentRepo, schedulingRepo, { customerId, serviceVisitId: directVisitId }).catch(() => {});
    }
  }

  if (agreedQuoteInvitationRepo) {
    await agreedQuoteInvitationRepo.markAgreedQuoteInvitationCompletedByBookingOrderId(bookingOrderId, new Date());
  }

  const after = await repo.findBookingOrderById(bookingOrderId);
  return { transitioned: changed, status: after?.status ?? null };
}
