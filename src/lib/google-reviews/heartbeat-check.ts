import "server-only";

import { createResendClient } from "@/lib/email/resend";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  MAX_ALERT_AGE_MS,
  MAX_ALERT_ATTEMPTS,
  boundErrorText,
  buildHeartbeatStaleAlert,
  computeRetryBackoffMs,
  isHeartbeatStale,
} from "./sync-health";

const FROM_ADDRESS = "CleanPerfecto <notifications@cleanperfecto.com>";

export interface HeartbeatAlertRow {
  id: string;
  alertKey: string;
  subject: string;
  body: string;
  deliveryState: "pending" | "sent" | "failed";
  attempts: number;
  nextAttemptAt: Date;
  createdAt: Date;
}

export interface HeartbeatCheckRepository {
  getHealthHeartbeatLastSuccessAt(): Promise<Date | null>;
  insertAlertIfAbsent(input: {
    alertKey: string;
    alertType: "heartbeat_stale";
    subject: string;
    body: string;
    now: Date;
  }): Promise<void>;
  listDeliverableHeartbeatAlerts(now: Date): Promise<HeartbeatAlertRow[]>;
  markAlertSent(input: {
    id: string;
    attempts: number;
    providerMessageId: string | null;
    now: Date;
  }): Promise<void>;
  markAlertFailed(input: {
    id: string;
    attempts: number;
    lastError: string;
    nextAttemptAt: Date;
    now: Date;
  }): Promise<void>;
}

export interface HeartbeatAlertEmailSender {
  send(input: {
    to: string;
    subject: string;
    text: string;
    idempotencyKey: string;
  }): Promise<{ sent: true; providerMessageId: string | null } | { sent: false; error: string }>;
}

export type HeartbeatCheckResult =
  | { ok: true; stale: false }
  | { ok: true; stale: true; delivery: "disabled" }
  | { ok: true; stale: true; delivery: "processed"; sentCount: number; failedCount: number };

export async function runHeartbeatCheck(params: {
  now: Date;
  repo: HeartbeatCheckRepository;
  sender: HeartbeatAlertEmailSender;
  recipientEmail: string | null;
}): Promise<HeartbeatCheckResult> {
  const { now, repo, sender, recipientEmail } = params;
  const lastSuccessAt = await repo.getHealthHeartbeatLastSuccessAt();

  if (!isHeartbeatStale(now, lastSuccessAt)) {
    return { ok: true, stale: false };
  }

  const alert = buildHeartbeatStaleAlert(now, lastSuccessAt);
  await repo.insertAlertIfAbsent({
    alertKey: alert.alertKey,
    alertType: alert.alertType,
    subject: alert.subject,
    body: alert.body,
    now,
  });

  const recipient = recipientEmail?.trim() || null;
  if (!recipient) {
    return { ok: true, stale: true, delivery: "disabled" };
  }

  const deliverable = await repo.listDeliverableHeartbeatAlerts(now);
  let sentCount = 0;
  let failedCount = 0;

  for (const row of deliverable) {
    const nextAttempts = row.attempts + 1;
    const outcome = await sender.send({
      to: recipient,
      subject: row.subject,
      text: row.body,
      idempotencyKey: row.alertKey,
    });

    if (outcome.sent) {
      await repo.markAlertSent({
        id: row.id,
        attempts: nextAttempts,
        providerMessageId: outcome.providerMessageId,
        now,
      });
      sentCount += 1;
    } else {
      await repo.markAlertFailed({
        id: row.id,
        attempts: nextAttempts,
        lastError: boundErrorText(outcome.error),
        nextAttemptAt: new Date(now.getTime() + computeRetryBackoffMs(nextAttempts)),
        now,
      });
      failedCount += 1;
    }
  }

  return { ok: true, stale: true, delivery: "processed", sentCount, failedCount };
}

export function createSupabaseHeartbeatCheckRepository(): HeartbeatCheckRepository {
  const supabase = createSupabaseAdminClient();

  return {
    async getHealthHeartbeatLastSuccessAt(): Promise<Date | null> {
      const { data, error } = await supabase
        .from("google_reviews_job_heartbeat")
        .select("last_success_at")
        .eq("job_name", "health")
        .maybeSingle();

      if (error) throw new Error("heartbeat_read_failed");
      if (!data?.last_success_at) return null;
      return new Date(data.last_success_at);
    },

    async insertAlertIfAbsent(input): Promise<void> {
      const iso = input.now.toISOString();
      const { error } = await supabase
        .from("google_reviews_alert_log")
        .upsert(
          {
            alert_key: input.alertKey,
            alert_type: input.alertType,
            subject: input.subject,
            body: input.body,
            delivery_state: "pending",
            next_attempt_at: iso,
            created_at: iso,
            updated_at: iso,
          },
          { onConflict: "alert_key", ignoreDuplicates: true }
        );

      if (error) throw new Error("alert_insert_failed");
    },

    async listDeliverableHeartbeatAlerts(now: Date): Promise<HeartbeatAlertRow[]> {
      const cutoffIso = new Date(now.getTime() - MAX_ALERT_AGE_MS).toISOString();
      const nowIso = now.toISOString();

      const { data, error } = await supabase
        .from("google_reviews_alert_log")
        .select("id, alert_key, subject, body, delivery_state, attempts, next_attempt_at, created_at")
        .eq("alert_type", "heartbeat_stale")
        .in("delivery_state", ["pending", "failed"])
        .is("request_id", null)
        .lt("attempts", MAX_ALERT_ATTEMPTS)
        .lte("next_attempt_at", nowIso)
        .gt("created_at", cutoffIso)
        .order("created_at", { ascending: true })
        .limit(10);

      if (error) throw new Error("alert_list_failed");
      return (data ?? []).map((row) => ({
        id: row.id as string,
        alertKey: row.alert_key as string,
        subject: row.subject as string,
        body: row.body as string,
        deliveryState: row.delivery_state as "pending" | "sent" | "failed",
        attempts: row.attempts as number,
        nextAttemptAt: new Date(row.next_attempt_at as string),
        createdAt: new Date(row.created_at as string),
      }));
    },

    async markAlertSent(input): Promise<void> {
      const iso = input.now.toISOString();
      const { error } = await supabase
        .from("google_reviews_alert_log")
        .update({
          delivery_state: "sent",
          attempts: input.attempts,
          provider_message_id: input.providerMessageId,
          last_error: null,
          last_attempt_at: iso,
          sent_at: iso,
          updated_at: iso,
        })
        .eq("id", input.id);

      if (error) throw new Error("alert_mark_sent_failed");
    },

    async markAlertFailed(input): Promise<void> {
      const iso = input.now.toISOString();
      const { error } = await supabase
        .from("google_reviews_alert_log")
        .update({
          delivery_state: "failed",
          attempts: input.attempts,
          last_error: input.lastError,
          last_attempt_at: iso,
          next_attempt_at: input.nextAttemptAt.toISOString(),
          updated_at: iso,
        })
        .eq("id", input.id);

      if (error) throw new Error("alert_mark_failed_failed");
    },
  };
}

export function createResendHeartbeatAlertSender(): HeartbeatAlertEmailSender {
  return {
    async send(input) {
      let resend: ReturnType<typeof createResendClient>;
      try {
        resend = createResendClient();
      } catch {
        return { sent: false, error: "resend_client_unavailable" };
      }

      try {
        const result = await resend.emails.send(
          {
            from: FROM_ADDRESS,
            to: input.to,
            subject: input.subject,
            text: input.text,
          },
          { idempotencyKey: input.idempotencyKey }
        );

        if (result.error) {
          return {
            sent: false,
            error: `${result.error.name ?? "resend_error"}: ${result.error.message ?? "unknown"}`,
          };
        }
        return { sent: true, providerMessageId: result.data?.id ?? null };
      } catch (err) {
        return {
          sent: false,
          error: err instanceof Error ? err.message : "unknown_error",
        };
      }
    },
  };
}
