import { enqueueNotification } from "@/lib/notifications/enqueue-notification";
import { enqueueReviewRequest } from "@/lib/review/enqueue-review-request";
import { isOutsideSettlement } from "@/lib/payments/settlement-guard";
import { replenishRecurringVisitPlans } from "./replenish-recurring-visit-plans";
import { cancelPendingReminder } from "./schedule-visit-reminder";
import { onVisitMayQualify } from "@/lib/referrals/production-hooks";
import type { SchedulingRepository } from "./repository";

export interface CompleteServiceVisitOptions {
  /**
   * Skip enqueuing the 'completed' customer notification for this
   * transition — used ONLY by finalize-and-send.ts, whose Finalize & Send
   * call already enqueues 'final_total_ready' immediately after this
   * function returns. Without this, a Pay Per Cleaning customer received
   * TWO post-cleaning emails ('completed' AND 'final_total_ready') for the
   * exact same event (owner-reported E2E issue, 2026-09-27). Every OTHER
   * caller (completeVisitAction's direct "Mark completed" admin button,
   * confirmFinalTotalAndPay's work_finished->completed crossing) leaves
   * this false/omitted and keeps sending 'completed' unchanged — for
   * completeVisitAction specifically, 'completed' is the ONLY post-cleaning
   * email that flow ever sends (it never runs Finalize & Send at all), so
   * removing it there would leave the customer with no notice at all.
   */
  skipCompletedNotification?: boolean;
}

/**
 * Completes a visit via the atomic complete_service_visit() Postgres
 * function (see supabase-scheduling-repository.ts / the CP-24 migration) —
 * the ONLY place package credit is ever consumed, and only exactly once even
 * under a retried/duplicate call. Accepts a visit currently 'scheduled'
 * (legacy direct-completion path, e.g. the prepaid package "Mark completed"
 * button) or 'work_finished' (the Finalize & Send path — see
 * finalize-and-send.ts).
 *
 * Side effects (events, notifications, review requests, horizon replenish)
 * run ONLY when the RPC reports that THIS call transitioned the visit
 * (boolean true). Application before/after status comparisons are not used
 * — they falsely report a change when an outside settlement completed the
 * visit between the reads. Pricing awaiting_completion -> awaiting_payment
 * is performed inside the same DB transaction under visit_payment_claim.
 */
export async function completeServiceVisit(
  repo: SchedulingRepository,
  serviceVisitId: string,
  actor?: string,
  options: CompleteServiceVisitOptions = {}
): Promise<boolean> {
  const before = await repo.findServiceVisitById(serviceVisitId);
  const changed = await repo.completeServiceVisitRpc(serviceVisitId);
  if (!changed) {
    return false;
  }

  const after = await repo.findServiceVisitById(serviceVisitId);

  await repo.insertServiceVisitEvent({
    serviceVisitId,
    eventType: "completed",
    actor: actor ?? null,
    previousState: { status: before?.status ?? "scheduled" },
    newState: { status: "completed" },
    notes: null,
  });
  await cancelPendingReminder(repo, serviceVisitId);

  // Pricing awaiting_completion -> awaiting_payment is now performed inside
  // complete_service_visit under the settlement lock. A belt-and-suspenders
  // conditional app update remains only for the awaiting_completion case and
  // never writes when payment is already settled outside.
  const [pricing, paymentAfter] = await Promise.all([
    repo.findServiceVisitPricingByVisitId(serviceVisitId),
    repo.findServiceVisitPaymentByVisitId(serviceVisitId),
  ]);
  const outsideSettled = isOutsideSettlement(paymentAfter);
  if (!outsideSettled && pricing?.paymentStatus === "awaiting_completion") {
    await repo.updateServiceVisitPricingPaymentStatus(serviceVisitId, "awaiting_payment");
  }

  // Notification insert is also guarded by the DB BEFORE INSERT trigger
  // (suppress_visit_notification_after_outside_settlement) and by
  // enqueueNotification's settlement check. Skip here when already settled.
  if (!options.skipCompletedNotification && !outsideSettled && before) {
    await enqueueNotification(repo, {
      serviceVisitId,
      customerId: before.customerId,
      notificationType: "completed",
      channel: "email",
      scheduledSendAt: new Date(),
      versionKey: "v1",
    });
  }

  if (after && !outsideSettled && before) {
    await enqueueReviewRequest(repo, {
      serviceVisitId,
      customerId: before.customerId,
      completedAtUtc: after.completedAt ?? new Date(),
      timezone: after.timezone,
      reviewRequestSuppressed: after.reviewRequestSuppressed,
    });
  }

  const recurringScheduleId =
    after?.recurringScheduleId ?? (await repo.findRecurringVisitPlanByServiceVisitId(serviceVisitId))?.recurringScheduleId ?? null;
  if (recurringScheduleId) {
    await replenishRecurringVisitPlans(repo, recurringScheduleId);
  }
  await onVisitMayQualify(serviceVisitId);

  return true;
}
