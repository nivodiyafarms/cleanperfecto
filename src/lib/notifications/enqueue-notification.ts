import { isOutsideSettlement } from "@/lib/payments/settlement-guard";
import type { SchedulingRepository } from "@/lib/scheduling/repository";
import type { ServiceVisitNotificationChannel, ServiceVisitNotificationType } from "@/lib/scheduling/types";

export interface EnqueueNotificationInput {
  /** Null only for notificationType='consent_required' — see NewServiceVisitNotificationRow's own doc comment. */
  serviceVisitId: string | null;
  customerId: string;
  notificationType: ServiceVisitNotificationType;
  channel: ServiceVisitNotificationChannel;
  scheduledSendAt: Date;
  /**
   * Distinguishes THIS logical notification occurrence so a retried
   * webhook/admin action/scheduling action/cron invocation can never create
   * a duplicate ledger row for the same business event, while a genuinely
   * NEW business event (a reschedule to a different time, a fresh
   * higher-than-before price needing approval) naturally mints a new key.
   * Convention: the confirmed_start_at ISO string for anything tied to a
   * specific appointment time; the newly computed total amount for a
   * pricing-approval notice; the active consent_version_id for
   * consent_required/consent_reminder; a fixed literal ("v1") for a type
   * that only ever fires once per visit regardless of any changing value
   * (cancelled, completed, review_request).
   */
  versionKey: string;
}

/** Visit notification types suppressed after an outside settlement (CP-24). Consent/legal types are never listed here. */
export const OUTSIDE_SETTLEMENT_SUPPRESSIBLE_NOTIFICATION_TYPES: ReadonlySet<ServiceVisitNotificationType> = new Set([
  "reminder_24h",
  "appointment_confirmed",
  "rescheduled",
  "completed",
  "final_total_ready",
  "review_request",
  "payment_succeeded",
  "payment_failed",
  "payment_action_required",
  "pricing_approval_required",
]);

/**
 * The one server-authoritative enqueue path every notification trigger
 * point goes through. idempotency_key =
 * "{customerId}:{serviceVisitId ?? 'none'}:{notificationType}:{channel}:{versionKey}"
 * — customerId leads the key (not just serviceVisitId) because
 * consent_required can have a null serviceVisitId, and two different
 * customers' null-visit requests must never collide into the same key. The
 * unique DB constraint on service_visit_notifications.idempotency_key (see
 * its migration) makes a duplicate enqueue attempt a safe no-op, never a
 * duplicate row, regardless of which caller retries.
 *
 * CP-24: suppressible types are refused here when an outside settlement
 * already paid the visit. The DB BEFORE INSERT trigger
 * suppress_visit_notification_after_outside_settlement is the durable
 * backstop if this check races.
 */
export async function enqueueNotification(repo: SchedulingRepository, input: EnqueueNotificationInput): Promise<{ inserted: boolean }> {
  if (
    input.serviceVisitId &&
    OUTSIDE_SETTLEMENT_SUPPRESSIBLE_NOTIFICATION_TYPES.has(input.notificationType)
  ) {
    const payment = await repo.findServiceVisitPaymentByVisitId(input.serviceVisitId);
    if (isOutsideSettlement(payment)) {
      return { inserted: false };
    }
  }

  const idempotencyKey = `${input.customerId}:${input.serviceVisitId ?? "none"}:${input.notificationType}:${input.channel}:${input.versionKey}`;
  return repo.insertServiceVisitNotification({
    serviceVisitId: input.serviceVisitId,
    customerId: input.customerId,
    notificationType: input.notificationType,
    channel: input.channel,
    scheduledSendAt: input.scheduledSendAt,
    idempotencyKey,
  });
}
